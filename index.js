// index.js (UPDATED)
import express from "express";
import multer from "multer";
import cors from "cors";
import path from "path";
import fs from "fs-extra";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { getImageHash, hammingDistanceHex, similarityFromHamming } from "./hash.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UPLOAD_DIR = path.join(__dirname, "uploads");
const ITEMS_JSON = path.join(UPLOAD_DIR, "items.json");

await fs.ensureDir(UPLOAD_DIR);
if (!await fs.pathExists(ITEMS_JSON)) {
  await fs.writeJson(ITEMS_JSON, []);
}

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// serve static frontend
app.use(express.static(path.join(__dirname, "public")));
// serve uploaded images
app.use("/uploads", express.static(UPLOAD_DIR));

// multer storage to disk
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    const name = Date.now().toString() + "-" + Math.round(Math.random() * 1e9) + ext;
    cb(null, name);
  }
});
const upload = multer({ storage });

// nodemailer transporter (Gmail)
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD
  }
});

// helper functions to read/write items
async function readItems() {
  return await fs.readJson(ITEMS_JSON);
}
async function writeItems(items) {
  await fs.writeJson(ITEMS_JSON, items, { spaces: 2 });
}

const MATCH_THRESHOLD = Number(process.env.MATCH_THRESHOLD || 70);

// POST /found  -- save found item
// Expect form-data: image (file), description (string, optional), email (finder's email)
app.post("/found", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: "Image required" });

    const filepath = path.join(UPLOAD_DIR, req.file.filename);
    const buffer = await fs.readFile(filepath);

    const hash = await getImageHash(buffer);

    const items = await readItems();
    const item = {
      id: Date.now().toString(),
      filename: req.file.filename,
      description: req.body.description || "",
      contactEmail: req.body.email || "",   // store finder email (if provided)
      hash,
      createdAt: new Date().toISOString()
    };

    items.push(item);
    await writeItems(items);

    // Send confirmation email to finder if email provided
    if (item.contactEmail) {
      const mailOptions = {
        from: `"${process.env.FROM_NAME || 'Lost & Found'}" <${process.env.FROM_EMAIL || process.env.GMAIL_USER}>`,
        to: item.contactEmail,
        subject: `Found item saved — ID ${item.id}`,
        html: `
          <p>Hi,</p>
          <p>Thanks — your found item has been saved to Smart Lost & Found.</p>
          <ul>
            <li><b>Item ID:</b> ${item.id}</li>
            <li><b>Description:</b> ${item.description || '—'}</li>
            <li><b>View image:</b> <a href="${getPublicUrl(req, `/uploads/${item.filename}`)}" target="_blank">Open image</a></li>
          </ul>
          <p>Share the item ID with the owner to speed up recovery.</p>
          <p>— Smart Lost & Found</p>
        `
      };

      transporter.sendMail(mailOptions).catch(err => {
        console.error("Error sending finder confirmation email:", err);
      });
    }

    res.json({ success: true, item: { id: item.id, filename: item.filename } });
  } catch (err) {
    console.error("Error in /found:", err);
    res.status(500).json({ success: false, error: err.message || String(err) });
  }
});

// POST /lost/query -- search for matches (and notify owner if match >= threshold)
// Expect form-data: image (file), ownerEmail (string)
app.post("/lost/query", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: "Image required" });
    const ownerEmail = req.body.ownerEmail || "";

    const buffer = await fs.readFile(path.join(UPLOAD_DIR, req.file.filename));
    const qhash = await getImageHash(buffer);

    const items = await readItems();

    const results = items.map(it => {
      const dist = hammingDistanceHex(qhash, it.hash);
      const sim = similarityFromHamming(dist);
      return {
        id: it.id,
        filename: it.filename,
        description: it.description,
        similarity: sim,
        contactEmail: it.contactEmail || ""
      };
    }).sort((a,b) => b.similarity - a.similarity);

    // If owner provided email, send notifications for good matches
    if (ownerEmail) {
      const matchesToNotify = results.filter(r => r.similarity >= MATCH_THRESHOLD);
      for (const m of matchesToNotify) {
        // Build email: include a public link to found image and contact (if available)
        const finderContact = m.contactEmail || "Not provided";
        const imgUrl = getPublicUrl(req, `/uploads/${m.filename}`);
        const mailOptions = {
          from: `"${process.env.FROM_NAME || 'Lost & Found'}" <${process.env.FROM_EMAIL || process.env.GMAIL_USER}>`,
          to: ownerEmail,
          subject: `Possible match found — ${m.similarity}% (item ${m.id})`,
          html: `
            <p>Hi,</p>
            <p>We found a possible match for your lost item (confidence: <b>${m.similarity}%</b>).</p>
            <ul>
              <li><b>Found Item ID:</b> ${m.id}</li>
              <li><b>Description:</b> ${m.description || '—'}</li>
              <li><b>Finder contact:</b> ${finderContact}</li>
              <li><b>Image:</b> <a href="${imgUrl}" target="_blank">Open image</a></li>
            </ul>
            <p>Please contact the finder to arrange recovery.</p>
            <p>— Smart Lost & Found</p>
          `
        };

        // send but do not block response; log errors
        transporter.sendMail(mailOptions).catch(err => {
          console.error("Error sending owner notification:", err);
        });
      }
    }

    res.json(results);
  } catch (err) {
    console.error("Error in /lost/query:", err);
    res.status(500).json({ success: false, error: err.message || String(err) });
  }
});

// simple endpoint to list items
app.get("/items", async (req, res) => {
  const items = await readItems();
  res.json(items);
});

function getPublicUrl(req, pathUrl) {
  // Build absolute URL (works for local dev and deployed envs with correct host)
  const host = req.get("host");
  const proto = req.protocol;
  return `${proto}://${host}${pathUrl}`;
}

const PORT = Number(process.env.PORT || 5050);
app.listen(PORT, () => console.log(`Server running on http://127.0.0.1:${PORT}`));
