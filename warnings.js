const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "warnings_data.json");

function load() {
  if (!fs.existsSync(FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
}

function save(data) {
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function addWarning(guildId, userId, reason, moderatorId) {
  const data = load();
  if (!data[guildId]) data[guildId] = {};
  if (!data[guildId][userId]) data[guildId][userId] = [];
  const entry = {
    id: data[guildId][userId].length + 1,
    reason,
    moderatorId,
    timestamp: new Date().toISOString(),
  };
  data[guildId][userId].push(entry);
  save(data);
  return entry;
}

function getWarnings(guildId, userId) {
  const data = load();
  return (data[guildId] && data[guildId][userId]) || [];
}

function clearWarnings(guildId, userId) {
  const data = load();
  if (data[guildId]) delete data[guildId][userId];
  save(data);
}

function removeWarning(guildId, userId, index) {
  const data = load();
  if (!data[guildId] || !data[guildId][userId]) return false;
  const warns = data[guildId][userId];
  const pos = warns.findIndex((w) => w.id === index);
  if (pos === -1) return false;
  warns.splice(pos, 1);
  warns.forEach((w, i) => (w.id = i + 1));
  save(data);
  return true;
}

module.exports = { addWarning, getWarnings, clearWarnings, removeWarning };
