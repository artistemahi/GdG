import TelegramBot from "node-telegram-bot-api";
import fs from "fs";

// ===============================
// 1. BOT SETUP
// ===============================
const token = "YOUR_TELEGRAM_BOT_TOKEN";

const bot = new TelegramBot(token, { polling: true });

// Make sure db folder + chatids.json exists
if (!fs.existsSync("db")) fs.mkdirSync("db");
if (!fs.existsSync("db/chatids.json")) fs.writeFileSync("db/chatids.json", "[]");

// ===============================
// 2. STORE CHAT IDS WHEN USER TYPES /start
// ===============================
bot.onText(/\/start/, msg => {
  const chatId = msg.chat.id;

  // Load existing chat ids
  const chatIds = JSON.parse(fs.readFileSync("db/chatids.json"));

  // Save only if new
  if (!chatIds.includes(chatId)) {
    chatIds.push(chatId);
    fs.writeFileSync("db/chatids.json", JSON.stringify(chatIds, null, 2));
  }

  bot.sendMessage(chatId, "You're now subscribed! You will get Lost & Found match alerts.");
});

// ===============================
// 3. EXPORT FUNCTION TO SEND NOTIFICATIONS
// ===============================
export function notifyMatches(item, matches) {
  const chatIds = JSON.parse(fs.readFileSync("db/chatids.json"));

  chatIds.forEach(id => {
    bot.sendMessage(
      id,
      `📢 Possible Match Found!\n\nUploaded Item ID: ${item.id}\nMatches: ${matches.length}`
    );
  });
}
