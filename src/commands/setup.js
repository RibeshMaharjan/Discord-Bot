import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { canSendGuildMessage } from "../events/memberAnnouncementChannel.js";
import { CommandError } from "../utils/buildError.js";

const ANNOUNCEMENT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export default {
  data: new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Configure the bot for this server")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName("announcements")
        .setDescription("Choose the channel for member join and leave announcements")
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("Where to post member announcements")
            .addChannelTypes(...ANNOUNCEMENT_CHANNEL_TYPES)
            .setRequired(true)
        )
    ),

  execute: async ({ interaction }) => {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild;
    if (guild === null || guild === undefined) {
      throw new CommandError("Run this command in the server you want to configure.");
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      throw new CommandError("You need the Manage Server permission to configure announcements.");
    }

    const channel = interaction.options.getChannel("channel", true);
    const validType = ANNOUNCEMENT_CHANNEL_TYPES.includes(channel?.type);
    if (!validType || !canSendGuildMessage(guild, channel)) {
      throw new CommandError(
        "Choose a channel in this server where I can view and send messages.",
        validType ? "BOT_PERMISSIONS" : "COMMAND_ERROR"
      );
    }

    await interaction.client.announcementSettings.setChannelId(guild.id, channel.id);
    await interaction.editReply(`Member announcements will be posted in <#${channel.id}>.`);
  },
};
