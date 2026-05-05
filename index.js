require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  PermissionFlagsBits,
} = require("discord.js");
const keepAlive = require("./keep_alive");
const { addWarning, getWarnings, clearWarnings, removeWarning } = require("./warnings");
const { setLogChannel, getLogChannel, clearLogChannel } = require("./logchannel");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
});

const PREFIX = process.env.PREFIX || "!";

function hasAdmin(member) {
  return member.permissions.has(PermissionFlagsBits.Administrator);
}

function hasMod(member) {
  return (
    member.permissions.has(PermissionFlagsBits.ManageMessages) ||
    member.permissions.has(PermissionFlagsBits.Administrator)
  );
}

function hasVP(member) {
  return (
    member.permissions.has(PermissionFlagsBits.ManageMessages) ||
    member.permissions.has(PermissionFlagsBits.Administrator)
  );
}

function embed(color, title, description) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description)
    .setTimestamp();
}

async function sendLog(guild, logEmbed) {
  const channelId = getLogChannel(guild.id);
  if (!channelId) return;
  try {
    const channel = await guild.channels.fetch(channelId);
    if (channel && channel.isTextBased()) {
      await channel.send({ embeds: [logEmbed] });
    }
  } catch {
    // Log channel may have been deleted; silently ignore
  }
}

function logEmbed(color, action, fields) {
  const e = new EmbedBuilder()
    .setColor(color)
    .setTitle(`📋 Mod Log — ${action}`)
    .setTimestamp();
  for (const { name, value } of fields) {
    e.addFields({ name, value: String(value), inline: true });
  }
  return e;
}

async function resolveTarget(guild, arg) {
  const id = arg.replace(/[<@!>]/g, "");
  try {
    return await guild.members.fetch(id);
  } catch {
    return null;
  }
}

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  client.user.setActivity(`${PREFIX}help | Moderation Bot`);
});

client.on("messageCreate", async (message) => {
  if (message.author.bot || !message.guild) return;
  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift().toLowerCase();
  const { guild, member } = message;

  try {
    // ─────────────────── !setlog ───────────────────
    if (command === "setlog") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}setlog <#channel>\``)] });

      const channelId = args[0].replace(/[<#>]/g, "");
      let channel;
      try {
        channel = await guild.channels.fetch(channelId);
      } catch {
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that channel.")] });
      }

      if (!channel || !channel.isTextBased())
        return message.reply({ embeds: [embed("#FF0000", "❌ Invalid", "Please mention a valid text channel.")] });

      setLogChannel(guild.id, channel.id);
      return message.reply({
        embeds: [embed("#00FF00", "✅ Log Channel Set", `All moderation actions will now be logged in ${channel}.`)],
      });
    }

    // ─────────────────── !clearlog ───────────────────
    if (command === "clearlog") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });

      clearLogChannel(guild.id);
      return message.reply({
        embeds: [embed("#FFA500", "🗑️ Log Channel Cleared", "Mod action logging has been disabled for this server.")],
      });
    }

    // ─────────────────── !warn ───────────────────
    if (command === "warn") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}warn <user> <reason>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      const reason = args.slice(1).join(" ") || "No reason provided";
      const entry = addWarning(guild.id, target.id, reason, member.id);
      const warns = getWarnings(guild.id, target.id);

      await message.reply({
        embeds: [embed("#FFA500", "⚠️ Warning Issued", `**User:** ${target.user.tag}\n**Reason:** ${reason}\n**Warning #${entry.id}** — Total: **${warns.length}**`)],
      });

      await sendLog(guild, logEmbed("#FFA500", "⚠️ Warn", [
        { name: "User", value: `${target.user.tag} (${target.id})` },
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Warning #", value: `#${entry.id} (Total: ${warns.length})` },
        { name: "Reason", value: reason },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !warnings ───────────────────
    if (command === "warnings") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}warnings <user>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      const warns = getWarnings(guild.id, target.id);
      if (warns.length === 0)
        return message.reply({ embeds: [embed("#00FF00", "✅ No Warnings", `${target.user.tag} has no warnings.`)] });

      const list = warns
        .map((w) => `**#${w.id}** — ${w.reason} *(${new Date(w.timestamp).toLocaleDateString()})*`)
        .join("\n");
      return message.reply({ embeds: [embed("#FFA500", `⚠️ Warnings for ${target.user.tag}`, list)] });
    }

    // ─────────────────── !clearwarn ───────────────────
    if (command === "clearwarn") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}clearwarn <user>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      const prevCount = getWarnings(guild.id, target.id).length;
      clearWarnings(guild.id, target.id);

      await message.reply({
        embeds: [embed("#00FF00", "✅ Warnings Cleared", `All warnings for **${target.user.tag}** have been removed.`)],
      });

      await sendLog(guild, logEmbed("#00FF00", "🗑️ Clear Warnings", [
        { name: "User", value: `${target.user.tag} (${target.id})` },
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Warnings Removed", value: `${prevCount}` },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !removewarn ───────────────────
    if (command === "removewarn") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0] || !args[1])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}removewarn <user> <#>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      const num = parseInt(args[1]);
      if (isNaN(num))
        return message.reply({ embeds: [embed("#FF0000", "❌ Invalid", "Warning number must be a valid integer.")] });

      const removed = removeWarning(guild.id, target.id, num);
      if (!removed)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", `Warning #${num} not found for ${target.user.tag}.`)] });

      await message.reply({
        embeds: [embed("#00FF00", "✅ Warning Removed", `Warning **#${num}** for **${target.user.tag}** has been removed.`)],
      });

      await sendLog(guild, logEmbed("#00FF00", "➖ Remove Warning", [
        { name: "User", value: `${target.user.tag} (${target.id})` },
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Warning #", value: `#${num}` },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !ban ───────────────────
    if (command === "ban") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}ban <user> <reason>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      if (!target.bannable)
        return message.reply({ embeds: [embed("#FF0000", "❌ Cannot Ban", "I cannot ban this user (higher role or owner).")] });

      const reason = args.slice(1).join(" ") || "No reason provided";
      await target.ban({ reason, deleteMessageSeconds: 0 });

      await message.reply({
        embeds: [embed("#FF0000", "🔨 Banned", `**${target.user.tag}** has been banned.\n**Reason:** ${reason}`)],
      });

      await sendLog(guild, logEmbed("#FF0000", "🔨 Ban", [
        { name: "User", value: `${target.user.tag} (${target.id})` },
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Reason", value: reason },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !kick ───────────────────
    if (command === "kick") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}kick <user> <reason>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      if (!target.kickable)
        return message.reply({ embeds: [embed("#FF0000", "❌ Cannot Kick", "I cannot kick this user (higher role or owner).")] });

      const reason = args.slice(1).join(" ") || "No reason provided";
      await target.kick(reason);

      await message.reply({
        embeds: [embed("#FF7F00", "👢 Kicked", `**${target.user.tag}** has been kicked.\n**Reason:** ${reason}`)],
      });

      await sendLog(guild, logEmbed("#FF7F00", "👢 Kick", [
        { name: "User", value: `${target.user.tag} (${target.id})` },
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Reason", value: reason },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !unban ───────────────────
    if (command === "unban") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}unban <user_id>\``)] });

      const id = args[0].replace(/[<@!>]/g, "");
      try {
        await guild.members.unban(id);
        await message.reply({
          embeds: [embed("#00FF00", "✅ Unbanned", `User with ID **${id}** has been unbanned.`)],
        });
        await sendLog(guild, logEmbed("#00FF00", "✅ Unban", [
          { name: "User ID", value: id },
          { name: "Moderator", value: `${member.user.tag}` },
          { name: "Channel", value: `${message.channel}` },
        ]));
      } catch {
        return message.reply({ embeds: [embed("#FF0000", "❌ Failed", "Could not unban. The ID may be invalid or the user is not banned.")] });
      }
      return;
    }

    // ─────────────────── !mute (timeout) ───────────────────
    if (command === "mute") {
      if (!hasMod(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Manage Messages** or higher to use this.")] });
      if (!args[0] || !args[1])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}mute <user> <seconds> [reason]\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      const seconds = parseInt(args[1]);
      if (isNaN(seconds) || seconds < 1)
        return message.reply({ embeds: [embed("#FF0000", "❌ Invalid", "Please provide a valid number of seconds (min 1).")] });

      const MAX_SECONDS = 28 * 24 * 60 * 60;
      if (seconds > MAX_SECONDS)
        return message.reply({ embeds: [embed("#FF0000", "❌ Too Long", "Maximum mute duration is 28 days (2,419,200 seconds).")] });

      if (!target.moderatable)
        return message.reply({ embeds: [embed("#FF0000", "❌ Cannot Mute", "I cannot timeout this user (higher role or owner).")] });

      const reason = args.slice(2).join(" ") || "No reason provided";
      await target.timeout(seconds * 1000, reason);

      const display =
        seconds >= 3600
          ? `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
          : seconds >= 60
          ? `${Math.floor(seconds / 60)}m ${seconds % 60}s`
          : `${seconds}s`;

      await message.reply({
        embeds: [embed("#808080", "🔇 Muted", `**${target.user.tag}** has been muted for **${display}**.\n**Reason:** ${reason}`)],
      });

      await sendLog(guild, logEmbed("#808080", "🔇 Mute", [
        { name: "User", value: `${target.user.tag} (${target.id})` },
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Duration", value: display },
        { name: "Reason", value: reason },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !unmute ───────────────────
    if (command === "unmute") {
      if (!hasMod(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Manage Messages** or higher to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}unmute <user>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      if (!target.moderatable)
        return message.reply({ embeds: [embed("#FF0000", "❌ Cannot Unmute", "I cannot remove the timeout for this user.")] });

      await target.timeout(null);

      await message.reply({
        embeds: [embed("#00FF00", "🔊 Unmuted", `**${target.user.tag}**'s timeout has been removed.`)],
      });

      await sendLog(guild, logEmbed("#00FF00", "🔊 Unmute", [
        { name: "User", value: `${target.user.tag} (${target.id})` },
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !role ───────────────────
    if (command === "role") {
      if (!hasAdmin(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Administrator** to use this.")] });
      if (!args[0] || !args[1])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}role <user> <role name or ID>\``)] });

      const target = await resolveTarget(guild, args[0]);
      if (!target)
        return message.reply({ embeds: [embed("#FF0000", "❌ Not Found", "Could not find that member.")] });

      const roleQuery = args.slice(1).join(" ").toLowerCase();
      const role =
        guild.roles.cache.get(roleQuery) ||
        guild.roles.cache.find((r) => r.name.toLowerCase() === roleQuery) ||
        guild.roles.cache.find((r) => r.name.toLowerCase().includes(roleQuery));

      if (!role)
        return message.reply({ embeds: [embed("#FF0000", "❌ Role Not Found", `No role found matching **${args.slice(1).join(" ")}**.`)] });

      if (target.roles.cache.has(role.id)) {
        await target.roles.remove(role);
        await message.reply({
          embeds: [embed("#FFA500", "🔄 Role Removed", `Removed **${role.name}** from **${target.user.tag}**.`)],
        });
        await sendLog(guild, logEmbed("#FFA500", "🔄 Role Removed", [
          { name: "User", value: `${target.user.tag} (${target.id})` },
          { name: "Moderator", value: `${member.user.tag}` },
          { name: "Role", value: role.name },
          { name: "Channel", value: `${message.channel}` },
        ]));
      } else {
        await target.roles.add(role);
        await message.reply({
          embeds: [embed("#00FF00", "✅ Role Assigned", `Added **${role.name}** to **${target.user.tag}**.`)],
        });
        await sendLog(guild, logEmbed("#00FF00", "✅ Role Assigned", [
          { name: "User", value: `${target.user.tag} (${target.id})` },
          { name: "Moderator", value: `${member.user.tag}` },
          { name: "Role", value: role.name },
          { name: "Channel", value: `${message.channel}` },
        ]));
      }
      return;
    }

    // ─────────────────── !purge ───────────────────
    if (command === "purge") {
      if (!hasVP(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Manage Messages** or higher to use this.")] });
      if (!args[0])
        return message.reply({ embeds: [embed("#FF0000", "❌ Usage", `\`${PREFIX}purge <amount>\``)] });

      const amount = parseInt(args[0]);
      if (isNaN(amount) || amount < 1 || amount > 100)
        return message.reply({ embeds: [embed("#FF0000", "❌ Invalid", "Please provide a number between **1** and **100**.")] });

      const deleted = await message.channel.bulkDelete(amount + 1, true);
      const count = deleted.size - 1;

      const reply = await message.channel.send({
        embeds: [embed("#00FF00", "🗑️ Purged", `Successfully deleted **${count}** message(s).`)],
      });
      setTimeout(() => reply.delete().catch(() => {}), 4000);

      await sendLog(guild, logEmbed("#00FF00", "🗑️ Purge", [
        { name: "Moderator", value: `${member.user.tag}` },
        { name: "Messages Deleted", value: `${count}` },
        { name: "Channel", value: `${message.channel}` },
      ]));
      return;
    }

    // ─────────────────── !setinvites ───────────────────
    if (command === "setinvites") {
      if (!hasMod(member))
        return message.reply({ embeds: [embed("#FF0000", "❌ No Permission", "You need **Manage Messages** or higher to use this.")] });

      return message.reply({
        embeds: [embed(
          "#FFA500",
          "ℹ️ Set Invites",
          "Discord does not expose an API to directly set a member's invite count.\n\nTo track invite counts, you need a dedicated invite-tracking bot such as **Invite Tracker** or build custom invite tracking using the `guildMemberAdd` event. This command is a placeholder noting that limitation."
        )],
      });
    }

    // ─────────────────── !help ───────────────────
    if (command === "help") {
      const e = new EmbedBuilder()
        .setColor("#5865F2")
        .setTitle("🛡️ Moderation Bot — Commands")
        .setDescription(`Prefix: \`${PREFIX}\``)
        .addFields(
          {
            name: "⚙️ Admin Commands",
            value: [
              `\`${PREFIX}warn <user> <reason>\` — Warn a user`,
              `\`${PREFIX}warnings <user>\` — View warnings`,
              `\`${PREFIX}clearwarn <user>\` — Clear all warnings`,
              `\`${PREFIX}removewarn <user> <#>\` — Remove a specific warning`,
              `\`${PREFIX}ban <user> <reason>\` — Ban a user`,
              `\`${PREFIX}kick <user> <reason>\` — Kick a user`,
              `\`${PREFIX}unban <id>\` — Unban by ID`,
              `\`${PREFIX}role <user> <role>\` — Assign/remove a role`,
              `\`${PREFIX}setlog <#channel>\` — Set mod log channel`,
              `\`${PREFIX}clearlog\` — Disable mod logging`,
            ].join("\n"),
          },
          {
            name: "🔧 Mod Commands",
            value: [
              `\`${PREFIX}mute <user> <seconds> [reason]\` — Timeout a user`,
              `\`${PREFIX}unmute <user>\` — Remove timeout`,
              `\`${PREFIX}setinvites <user> <amount>\` — Set invite count`,
            ].join("\n"),
          },
          {
            name: "🏅 VP Commands",
            value: [`\`${PREFIX}purge <amount>\` — Delete messages (1–100)`].join("\n"),
          }
        )
        .setTimestamp();
      return message.reply({ embeds: [e] });
    }
  } catch (err) {
    console.error(`Error in command "${command}":`, err);
    message.reply({ embeds: [embed("#FF0000", "❌ Error", `An unexpected error occurred: \`${err.message}\``)] }).catch(() => {});
  }
});

keepAlive();
client.login(process.env.TOKEN);
