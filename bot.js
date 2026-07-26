require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  REST,
  Routes,
} = require('discord.js');
const fs = require('fs');
const path = require('path');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
});

const TOKEN = process.env.TOKEN;
const OWNER_ID = process.env.OWNER_ID;
const GUILD_ID = process.env.GUILD_ID;
const LOGO_URL = process.env.LOGO_URL || '';
const BANNER_URL = process.env.BANNER_URL || '';
const PRODUK_PATH = path.join(__dirname, 'produk.json');

// Bikin embed yang otomatis punya logo (thumbnail) + banner (image) di setiap pesan
function brandedEmbed() {
  const embed = new EmbedBuilder();
  if (LOGO_URL) embed.setThumbnail(LOGO_URL);
  if (BANNER_URL) embed.setImage(BANNER_URL);
  return embed;
}

// ================= DATA PRODUK =================
function loadProduk() {
  if (!fs.existsSync(PRODUK_PATH)) {
    const defaultData = [
      { nama: 'Bot Ticket System', harga: '50k', desc: 'Sistem ticket lengkap + transkrip' },
      { nama: 'Bot Ekonomi (RPG)', harga: '150k', desc: 'Full ekonomi, inventory, level' },
      { nama: 'Jasa Custom Bot', harga: 'Nego', desc: 'Request fitur sesuai kebutuhan' },
    ];
    fs.writeFileSync(PRODUK_PATH, JSON.stringify(defaultData, null, 2));
    return defaultData;
  }
  return JSON.parse(fs.readFileSync(PRODUK_PATH, 'utf8'));
}
function saveProduk(data) {
  fs.writeFileSync(PRODUK_PATH, JSON.stringify(data, null, 2));
}

// ================= DATA INVITE =================
const INVITE_PATH = path.join(__dirname, 'invites.json');

function loadInviteData() {
  if (!fs.existsSync(INVITE_PATH)) {
    fs.writeFileSync(INVITE_PATH, JSON.stringify({}, null, 2));
    return {};
  }
  return JSON.parse(fs.readFileSync(INVITE_PATH, 'utf8'));
}
function saveInviteData(data) {
  fs.writeFileSync(INVITE_PATH, JSON.stringify(data, null, 2));
}

// Cache invite terakhir per server, dipakai buat bandingin siapa yang uses-nya nambah
const inviteCache = new Map();

// ================= ANTI-SPAM & FILTER KATA KASAR =================
const BADWORDS_PATH = path.join(__dirname, 'badwords.json');

function loadBadwords() {
  if (!fs.existsSync(BADWORDS_PATH)) {
    const defaultWords = ['anjing', 'bangsat', 'kontol', 'goblok', 'tolol', 'memek', 'babi', 'asu'];
    fs.writeFileSync(BADWORDS_PATH, JSON.stringify(defaultWords, null, 2));
    return defaultWords;
  }
  return JSON.parse(fs.readFileSync(BADWORDS_PATH, 'utf8'));
}
function saveBadwords(data) {
  fs.writeFileSync(BADWORDS_PATH, JSON.stringify(data, null, 2));
}

const spamTracker = new Map(); // userId -> [timestamp, timestamp, ...]
const pelanggaranTracker = new Map(); // userId -> jumlah pelanggaran

// ================= SLASH COMMANDS =================
const commands = [
  new SlashCommandBuilder()
    .setName('produk')
    .setDescription('Lihat katalog produk & jasa yang tersedia'),

  new SlashCommandBuilder()
    .setName('order')
    .setDescription('Buat ticket order / konsultasi jasa'),

  new SlashCommandBuilder()
    .setName('testimoni')
    .setDescription('Kirim testimoni setelah order selesai')
    .addStringOption((opt) =>
      opt.setName('pesan').setDescription('Isi testimoni kamu').setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('addproduk')
    .setDescription('[ADMIN] Tambah produk baru ke katalog')
    .addStringOption((opt) => opt.setName('nama').setDescription('Nama produk').setRequired(true))
    .addStringOption((opt) => opt.setName('harga').setDescription('Harga produk').setRequired(true))
    .addStringOption((opt) => opt.setName('deskripsi').setDescription('Deskripsi produk').setRequired(true)),

  new SlashCommandBuilder()
    .setName('close')
    .setDescription('[ADMIN] Tutup ticket order ini'),

  new SlashCommandBuilder()
    .setName('buatrole')
    .setDescription('[ADMIN] Buat role baru di server')
    .addStringOption((opt) => opt.setName('nama').setDescription('Nama role').setRequired(true))
    .addStringOption((opt) => opt.setName('warna').setDescription('Kode warna hex, contoh #5865F2').setRequired(false))
    .addBooleanOption((opt) => opt.setName('tampil_terpisah').setDescription('Tampilkan role terpisah di list member (hoist)').setRequired(false))
    .addBooleanOption((opt) => opt.setName('bisa_mention').setDescription('Apakah role bisa di-mention semua orang').setRequired(false)),

  new SlashCommandBuilder()
    .setName('buatchannel')
    .setDescription('[ADMIN] Buat channel baru di server')
    .addStringOption((opt) => opt.setName('nama').setDescription('Nama channel').setRequired(true))
    .addStringOption((opt) =>
      opt
        .setName('tipe')
        .setDescription('Jenis channel')
        .setRequired(false)
        .addChoices({ name: 'Text', value: 'text' }, { name: 'Voice', value: 'voice' })
    )
    .addStringOption((opt) => opt.setName('kategori').setDescription('Nama kategori (dibuat otomatis jika belum ada)').setRequired(false))
    .addRoleOption((opt) => opt.setName('role_akses').setDescription('Jika diisi, channel jadi privat khusus role ini').setRequired(false)),

  new SlashCommandBuilder()
    .setName('setupserver')
    .setDescription('[ADMIN] Auto-setup lengkap: role, kategori & channel jualan'),

  new SlashCommandBuilder()
    .setName('resetserver')
    .setDescription('[OWNER] Hapus semua role & channel yang dibuat oleh /setupserver'),

  new SlashCommandBuilder()
    .setName('kontenserver')
    .setDescription('[OWNER] Isi otomatis channel info (welcome, rules, cara-order, dll) dengan konten default'),

  new SlashCommandBuilder()
    .setName('confirmpayment')
    .setDescription('[ADMIN] Konfirmasi pembayaran ticket ini & kasih role Customer (jalankan di dalam channel ticket)'),

  new SlashCommandBuilder()
    .setName('addbadword')
    .setDescription('[ADMIN] Tambah kata ke filter otomatis anti-spam')
    .addStringOption((opt) => opt.setName('kata').setDescription('Kata yang mau diblokir').setRequired(true)),

  new SlashCommandBuilder()
    .setName('removebadword')
    .setDescription('[ADMIN] Hapus kata dari filter otomatis')
    .addStringOption((opt) => opt.setName('kata').setDescription('Kata yang mau dihapus dari filter').setRequired(true)),

  new SlashCommandBuilder()
    .setName('listbadword')
    .setDescription('[ADMIN] Lihat daftar kata yang difilter otomatis'),
].map((cmd) => cmd.toJSON());

// ================= STATUS BOT ONLINE/OFFLINE =================
let statusMessage = null;

function buatEmbedStatus(online = true) {
  const totalDetik = Math.floor((client.uptime || 0) / 1000);
  const jam = Math.floor(totalDetik / 3600);
  const menit = Math.floor((totalDetik % 3600) / 60);
  const detik = totalDetik % 60;

  const guild = client.guilds.cache.get(GUILD_ID);

  return brandedEmbed()
    .setTitle(online ? '🟢 Bot Online' : '🔴 Bot Offline')
    .setColor(online ? '#57F287' : '#ED4245')
    .setDescription(online ? 'Bot sedang aktif dan siap melayani order! 🚀' : 'Bot sedang tidak aktif / dalam maintenance.')
    .addFields(
      { name: '📶 Ping', value: online ? `${client.ws.ping}ms` : '-', inline: true },
      { name: '⏱️ Uptime', value: online ? `${jam}j ${menit}m ${detik}d` : '-', inline: true },
      { name: '👥 Total Member', value: guild ? `${guild.memberCount}` : '-', inline: true },
      { name: '📁 Total Channel', value: guild ? `${guild.channels.cache.size}` : '-', inline: true },
      { name: '🕐 Update Terakhir', value: `<t:${Math.floor(Date.now() / 1000)}:R>`, inline: true }
    )
    .setFooter({ text: guild ? guild.name : 'Server' });
}

async function updateStatusBot(online = true) {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const channel = guild.channels.cache.find((c) => c.name === '📊┃status-bot');
    if (!channel) return;

    const embed = buatEmbedStatus(online);

    if (!statusMessage) {
      // Cari pesan status lama biar nggak bikin baru tiap restart
      const pesanLama = await channel.messages.fetch({ limit: 10 }).catch(() => null);
      statusMessage = pesanLama ? pesanLama.find((m) => m.author.id === client.user.id) : null;
    }

    if (statusMessage) {
      await statusMessage.edit({ embeds: [embed] });
    } else {
      statusMessage = await channel.send({ embeds: [embed] });
    }
  } catch (err) {
    console.error('⚠️ Gagal update status bot:', err.message);
  }
}

client.once('ready', async () => {
  console.log(`✅ Bot aktif sebagai ${client.user.tag}`);

  const rest = new REST({ version: '10' }).setToken(TOKEN);
  try {
    await rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), {
      body: commands,
    });
    console.log('✅ Slash command berhasil didaftarkan');
  } catch (err) {
    console.error(err);
  }

  client.user.setActivity('!produk | Jasa Bot Discord', { type: 3 });

  // Simpan data invite awal biar bisa dibandingkan pas ada yang join
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const invites = await guild.invites.fetch();
    inviteCache.set(guild.id, new Map(invites.map((inv) => [inv.code, inv.uses])));
    console.log(`✅ Cache invite dimuat (${invites.size} invite aktif)`);
  } catch (err) {
    console.error('⚠️ Gagal memuat invite awal (pastikan bot punya izin Manage Server):', err.message);
  }

  // Kirim status online pertama kali, lalu update tiap 5 menit
  await updateStatusBot(true);
  setInterval(() => updateStatusBot(true), 5 * 60 * 1000);
});

// Update status jadi offline kalau bot dimatikan secara normal (ctrl+c, restart pm2, dll)
async function matikanDenganAman(sinyal) {
  console.log(`\n⚠️ Menerima sinyal ${sinyal}, mengupdate status jadi offline...`);
  await updateStatusBot(false);
  process.exit(0);
}
process.on('SIGINT', () => matikanDenganAman('SIGINT'));
process.on('SIGTERM', () => matikanDenganAman('SIGTERM'));

// ================= WELCOME MEMBER BARU =================
client.on('guildMemberAdd', async (member) => {
  const channel = member.guild.channels.cache.find((c) => c.name === '👋┃welcome');

  // ---- Deteksi siapa yang invite ----
  let inviterText = '❓ Tidak diketahui (invite vanity URL atau tidak lewat link)';
  try {
    const guild = member.guild;
    const invitesBaru = await guild.invites.fetch();
    const cacheLama = inviteCache.get(guild.id) || new Map();

    const usedInvite = invitesBaru.find((inv) => (cacheLama.get(inv.code) || 0) < inv.uses);

    // Update cache buat perbandingan selanjutnya
    inviteCache.set(guild.id, new Map(invitesBaru.map((inv) => [inv.code, inv.uses])));

    if (usedInvite && usedInvite.inviter) {
      const inviterId = usedInvite.inviter.id;
      const data = loadInviteData();
      data[inviterId] = (data[inviterId] || 0) + 1;
      saveInviteData(data);
      inviterText = `<@${inviterId}> (total invite: **${data[inviterId]}**)`;
    }
  } catch (err) {
    console.error('⚠️ Gagal deteksi inviter:', err.message);
  }

  if (!channel) return;

  const totalMember = member.guild.memberCount;

  const embed = brandedEmbed()
    .setTitle('🎉 Member Baru Bergabung!')
    .setColor('#57F287')
    .setThumbnail(member.user.displayAvatarURL({ extension: 'png', size: 256 }))
    .setDescription(
      `Halo ${member}, selamat datang di **${member.guild.name}**! 🎊\n\n` +
        'Yuk cus verifikasi diri dulu di `✅┃verifikasi` biar bisa akses semua channel, terus mampir ke `🛒┃produk-list` buat lihat katalog jasa & bot yang kami tawarkan!'
    )
    .addFields(
      { name: '👤 Member Ke-', value: `${totalMember}`, inline: true },
      { name: '📅 Bergabung Pada', value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
      { name: '📨 Diundang Oleh', value: inviterText, inline: false }
    )
    .setFooter({ text: `${member.guild.name} • Jasa Developer Discord Bot` });

  channel.send({ content: `👋 Selamat datang ${member}!`, embeds: [embed] }).catch((err) => {
    console.error('Gagal kirim welcome message:', err);
  });
});

// ================= GOODBYE MEMBER KELUAR =================
client.on('guildMemberRemove', async (member) => {
  const channel = member.guild.channels.cache.find((c) => c.name === '👋┃welcome');
  if (!channel) return;

  const totalMember = member.guild.memberCount;

  const embed = brandedEmbed()
    .setTitle('😢 Sampai Jumpa!')
    .setColor('#ED4245')
    .setThumbnail(member.user.displayAvatarURL({ extension: 'png', size: 256 }))
    .setDescription(`**${member.user.tag}** telah meninggalkan server. Semoga kita ketemu lagi lain waktu! 👋`)
    .addFields({ name: '👥 Sisa Member Sekarang', value: `${totalMember}`, inline: true })
    .setFooter({ text: `${member.guild.name} • Jasa Developer Discord Bot` });

  channel.send({ embeds: [embed] }).catch((err) => {
    console.error('Gagal kirim goodbye message:', err);
  });
});

// ================= ANTI-SPAM & FILTER KATA KASAR =================
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild || !message.member) return;
  if (message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return; // admin/dev kebal dari filter

  const now = Date.now();

  // ---- 1. Deteksi spam (pesan terlalu cepat & banyak) ----
  const timestamps = spamTracker.get(message.author.id) || [];
  const recentTimestamps = timestamps.filter((t) => now - t < 6000); // 6 detik terakhir
  recentTimestamps.push(now);
  spamTracker.set(message.author.id, recentTimestamps);

  if (recentTimestamps.length > 5) {
    spamTracker.set(message.author.id, []); // reset biar ga langsung trigger lagi tiap pesan
    return tindakPelanggaran(message, 'Spam (kirim pesan terlalu cepat/banyak)');
  }

  // ---- 2. Filter kata kasar ----
  const badwords = loadBadwords();
  const isiPesan = message.content.toLowerCase();
  const kataDitemukan = badwords.find((kata) => new RegExp(`\\b${kata}\\b`, 'i').test(isiPesan));

  if (kataDitemukan) {
    return tindakPelanggaran(message, 'Menggunakan kata tidak pantas');
  }
});

async function tindakPelanggaran(message, alasan) {
  await message.delete().catch(() => {});

  const jumlah = (pelanggaranTracker.get(message.author.id) || 0) + 1;
  pelanggaranTracker.set(message.author.id, jumlah);

  const peringatan = await message.channel
    .send(`⚠️ ${message.author}, pesan kamu dihapus otomatis. Alasan: **${alasan}**. (Pelanggaran ke-${jumlah})`)
    .catch(() => null);
  if (peringatan) setTimeout(() => peringatan.delete().catch(() => {}), 8000);

  // Log ke channel mod-log
  const logChannel = message.guild.channels.cache.find((c) => c.name === '🛡️┃mod-log');
  if (logChannel) {
    const embedLog = brandedEmbed()
      .setTitle('🚨 Pelanggaran Terdeteksi')
      .setColor('#ED4245')
      .addFields(
        { name: 'User', value: `${message.author} (${message.author.tag})`, inline: true },
        { name: 'Channel', value: `${message.channel}`, inline: true },
        { name: 'Alasan', value: alasan, inline: false },
        { name: 'Total Pelanggaran', value: `${jumlah}`, inline: true }
      )
      .setTimestamp();
    logChannel.send({ embeds: [embedLog] }).catch(() => {});
  }

  // Timeout otomatis kalau udah 3x melanggar
  if (jumlah >= 3) {
    try {
      await message.member.timeout(10 * 60 * 1000, `Auto-moderasi: ${jumlah}x pelanggaran (${alasan})`);
      pelanggaranTracker.set(message.author.id, 0); // reset setelah kena timeout

      if (logChannel) {
        const embedTimeout = brandedEmbed()
          .setTitle('⏱️ Member Di-timeout Otomatis')
          .setColor('#ED4245')
          .setDescription(`${message.author} di-timeout **10 menit** karena melanggar 3x berturut-turut.`)
          .setTimestamp();
        logChannel.send({ embeds: [embedTimeout] }).catch(() => {});
      }
    } catch (err) {
      console.error('⚠️ Gagal timeout member (cek izin Moderate Members):', err.message);
    }
  }
}

// ================= INTERACTION HANDLER =================
client.on('interactionCreate', async (interaction) => {
  // ----- SLASH COMMANDS -----
  if (interaction.isChatInputCommand()) {
    const { commandName } = interaction;

    // ---- /produk ----
    if (commandName === 'produk') {
      const produkList = loadProduk();

      const embed = brandedEmbed()
        .setTitle('🛒 Katalog Produk & Jasa')
        .setColor('#5865F2')
        .setDescription('Berikut daftar bot & jasa development yang tersedia:')
        .setFooter({ text: 'Klik tombol Order di bawah untuk mulai pemesanan' })
        .setTimestamp();

      produkList.forEach((p, i) => {
        embed.addFields({
          name: `${i + 1}. ${p.nama} — 💰 ${p.harga}`,
          value: p.desc,
        });
      });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('btn_order')
          .setLabel('🎫 Order Sekarang')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('btn_premium')
          .setLabel('⭐ Fitur Premium')
          .setStyle(ButtonStyle.Primary)
      );

      return interaction.reply({ embeds: [embed], components: [row] });
    }

    // ---- /order ----
    if (commandName === 'order') {
      return buatTicket(interaction);
    }

    // ---- /testimoni ----
    if (commandName === 'testimoni') {
      const pesan = interaction.options.getString('pesan');
      const embed = brandedEmbed()
        .setAuthor({
          name: interaction.user.username,
          iconURL: interaction.user.displayAvatarURL(),
        })
        .setDescription(`⭐⭐⭐⭐⭐\n"${pesan}"`)
        .setColor('#FFD700')
        .setTimestamp();

      const testiChannel = interaction.guild.channels.cache.find(
        (c) => c.name === '⭐┃testimoni'
      );

      if (testiChannel) testiChannel.send({ embeds: [embed] });

      return interaction.reply({ content: '✅ Terima kasih atas testimoninya!', ephemeral: true });
    }

    // ---- /addproduk (admin only) ----
    if (commandName === 'addproduk') {
      if (interaction.user.id !== OWNER_ID) {
        return interaction.reply({ content: '❌ Kamu tidak punya akses.', ephemeral: true });
      }
      const nama = interaction.options.getString('nama');
      const harga = interaction.options.getString('harga');
      const deskripsi = interaction.options.getString('deskripsi');

      const data = loadProduk();
      data.push({ nama, harga, desc: deskripsi });
      saveProduk(data);

      return interaction.reply({ content: `✅ Produk **${nama}** berhasil ditambahkan.`, ephemeral: true });
    }

    // ---- /close (admin only, dipakai di dalam ticket) ----
    if (commandName === 'close') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ content: '❌ Kamu tidak punya izin untuk menutup ticket.', ephemeral: true });
      }
      await interaction.reply('🔒 Ticket akan ditutup dalam 5 detik...');
      setTimeout(() => interaction.channel.delete().catch(() => {}), 5000);
    }

    // ---- /buatrole (admin only) ----
    if (commandName === 'buatrole') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageRoles)) {
        return interaction.reply({ content: '❌ Kamu tidak punya izin Manage Roles.', ephemeral: true });
      }
      const nama = interaction.options.getString('nama');
      const warna = interaction.options.getString('warna') || '#5865F2';
      const hoist = interaction.options.getBoolean('tampil_terpisah') ?? false;
      const mentionable = interaction.options.getBoolean('bisa_mention') ?? false;

      try {
        const role = await interaction.guild.roles.create({
          name: nama,
          colors: { primary: warna },
          hoist,
          mentionable,
          reason: `Dibuat oleh ${interaction.user.tag} via bot`,
        });
        return interaction.reply({ content: `✅ Role ${role} berhasil dibuat.` });
      } catch (err) {
        console.error(err);
        return interaction.reply({
          content: '❌ Gagal membuat role. Cek format warna (#RRGGBB) & pastikan bot punya izin Manage Roles serta posisinya di atas role yang mau dibuat.',
          ephemeral: true,
        });
      }
    }

    // ---- /buatchannel (admin only) ----
    if (commandName === 'buatchannel') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ content: '❌ Kamu tidak punya izin Manage Channels.', ephemeral: true });
      }
      const nama = interaction.options.getString('nama');
      const tipe = interaction.options.getString('tipe') || 'text';
      const namaKategori = interaction.options.getString('kategori');
      const roleAkses = interaction.options.getRole('role_akses');

      try {
        let kategori = null;
        if (namaKategori) {
          kategori = interaction.guild.channels.cache.find(
            (c) => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === namaKategori.toLowerCase()
          );
          if (!kategori) {
            kategori = await interaction.guild.channels.create({
              name: namaKategori,
              type: ChannelType.GuildCategory,
            });
          }
        }

        const permissionOverwrites = [];
        if (roleAkses) {
          permissionOverwrites.push(
            { id: interaction.guild.roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
            { id: roleAkses.id, allow: [PermissionFlagsBits.ViewChannel] }
          );
        }

        const channel = await interaction.guild.channels.create({
          name: nama,
          type: tipe === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText,
          parent: kategori ? kategori.id : null,
          permissionOverwrites,
        });

        return interaction.reply({ content: `✅ Channel ${channel} berhasil dibuat${kategori ? ` di kategori **${kategori.name}**` : ''}.` });
      } catch (err) {
        console.error(err);
        return interaction.reply({ content: '❌ Gagal membuat channel. Cek izin bot (Manage Channels).', ephemeral: true });
      }
    }

    // ---- /setupserver (owner only) — full auto setup + verifikasi ----
    if (commandName === 'setupserver') {
      if (interaction.user.id !== OWNER_ID) {
        return interaction.reply({ content: '❌ Hanya owner yang bisa menjalankan setup.', ephemeral: true });
      }
      await interaction.deferReply();
      const guild = interaction.guild;
      const everyone = guild.roles.everyone;

      try {
        // ===== 1. BUAT SEMUA ROLE =====
        const buatRoleJikaBelumAda = async (nama, opsi) => {
          let role = guild.roles.cache.find((r) => r.name === nama);
          if (!role) {
            const { color, ...rest } = opsi;
            role = await guild.roles.create({
              name: nama,
              ...(color ? { colors: { primary: color } } : {}),
              ...rest,
            });
          }
          return role;
        };

        const verifiedRole = await buatRoleJikaBelumAda('✅ Verified', {
          color: '#3BA55D',
          hoist: false,
          mentionable: false,
        });
        const adminRole = await buatRoleJikaBelumAda('🛠️ Admin Jasa', {
          color: '#ED4245',
          hoist: true,
          permissions: [
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.ManageRoles,
            PermissionFlagsBits.ManageMessages,
            PermissionFlagsBits.KickMembers,
          ],
        });
        const devRole = await buatRoleJikaBelumAda('🔧 Developer', {
          color: '#5865F2',
          hoist: true,
          permissions: [PermissionFlagsBits.ManageMessages],
        });
        const premiumRole = await buatRoleJikaBelumAda('💎 Premium Customer', {
          color: '#FFD700',
          hoist: true,
          mentionable: true,
        });
        const customerRole = await buatRoleJikaBelumAda('🙋 Customer', {
          color: '#57F287',
          hoist: true,
          mentionable: true,
        });

        // ===== 2. BUAT KATEGORI =====
        // Semua kategori "inti" hanya bisa dilihat yang sudah Verified.
        // Kategori gerbang verifikasi tetap terbuka untuk semua orang.
        const overwriteVerifiedOnly = [
          { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
          { id: verifiedRole.id, allow: [PermissionFlagsBits.ViewChannel] },
        ];

        const buatKategoriJikaBelumAda = async (nama, overwrites = []) => {
          let kat = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === nama);
          if (!kat) kat = await guild.channels.create({ name: nama, type: ChannelType.GuildCategory, permissionOverwrites: overwrites });
          return kat;
        };

        const katMulai = await buatKategoriJikaBelumAda('🚀 MULAI DI SINI');
        const katInfo = await buatKategoriJikaBelumAda('📢 INFORMASI', overwriteVerifiedOnly);
        const katJasa = await buatKategoriJikaBelumAda('🛒 JASA DEVELOPER', overwriteVerifiedOnly);
        const katTicket = await buatKategoriJikaBelumAda('🎫 ORDER & TICKET', [
          { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
          { id: verifiedRole.id, allow: [PermissionFlagsBits.ViewChannel] },
          { id: adminRole.id, allow: [PermissionFlagsBits.ViewChannel] },
          { id: devRole.id, allow: [PermissionFlagsBits.ViewChannel] },
        ]);
        const katKomunitas = await buatKategoriJikaBelumAda('💬 KOMUNITAS', overwriteVerifiedOnly);
        const katBantuan = await buatKategoriJikaBelumAda('🆘 BANTUAN', overwriteVerifiedOnly);

        // ===== 3. BUAT CHANNEL =====
        const buatChannelJikaBelumAda = async (nama, parent, overwrites = [], topic = '') => {
          let ch = guild.channels.cache.find((c) => c.name === nama && c.parentId === parent.id);
          let baru = false;
          if (!ch) {
            ch = await guild.channels.create({
              name: nama,
              type: ChannelType.GuildText,
              parent: parent.id,
              permissionOverwrites: overwrites,
              topic,
            });
            baru = true;
          }
          return { ch, baru };
        };

        // ---- 🚀 MULAI DI SINI (terbuka untuk semua, termasuk yang belum verifikasi) ----
        const readOnlyUntukSemua = [{ id: everyone, deny: [PermissionFlagsBits.SendMessages] }];

        const { ch: chVerifikasi, baru: verifikasiBaru } = await buatChannelJikaBelumAda(
          '✅┃verifikasi',
          katMulai,
          readOnlyUntukSemua,
          'Verifikasi diri untuk membuka akses seluruh channel'
        );

        if (verifikasiBaru) {
          const embedVerif = brandedEmbed()
            .setTitle('✅ Verifikasi Keanggotaan')
            .setColor('#3BA55D')
            .setDescription(
              'Selamat datang! Klik tombol di bawah ini untuk verifikasi diri.\n\n' +
                'Setelah verifikasi, kamu akan otomatis mendapat akses ke seluruh channel server (info produk, komunitas, support, dll).'
            );
          const rowVerif = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('btn_verify').setLabel('✅ Verifikasi Sekarang').setStyle(ButtonStyle.Success)
          );
          await chVerifikasi.send({ embeds: [embedVerif], components: [rowVerif] });
        }

        await buatChannelJikaBelumAda(
          '📌┃cara-order',
          katMulai,
          readOnlyUntukSemua,
          'Panduan cara order step by step'
        );

        // ---- 📢 INFORMASI ----
        await buatChannelJikaBelumAda('👋┃welcome', katInfo, readOnlyUntukSemua, 'Selamat datang di server jasa developer!');
        await buatChannelJikaBelumAda('📜┃rules', katInfo, readOnlyUntukSemua, 'Peraturan server & transaksi');
        await buatChannelJikaBelumAda('📢┃announcement', katInfo, readOnlyUntukSemua, 'Info promo & update produk');
        await buatChannelJikaBelumAda('📊┃status-bot', katInfo, readOnlyUntukSemua, 'Status online/offline bot & server, update otomatis tiap 5 menit');

        // ---- 🛒 JASA DEVELOPER ----
        await buatChannelJikaBelumAda('🛒┃produk-list', katJasa, [], 'Katalog produk & jasa — pakai /produk');
        await buatChannelJikaBelumAda('🔥┃promo', katJasa, readOnlyUntukSemua, 'Flash sale & diskon spesial');
        await buatChannelJikaBelumAda('⭐┃testimoni', katJasa, readOnlyUntukSemua, 'Testimoni customer — pakai /testimoni');
        await buatChannelJikaBelumAda('❓┃faq', katJasa, readOnlyUntukSemua, 'Pertanyaan yang sering ditanyakan');

        // ---- 🎫 ORDER & TICKET ----
        await buatChannelJikaBelumAda('💳┃info-pembayaran', katTicket, readOnlyUntukSemua, 'Metode pembayaran yang diterima');
        await buatChannelJikaBelumAda('📋┃order-log', katTicket, [
          { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
          { id: adminRole.id, allow: [PermissionFlagsBits.ViewChannel] },
          { id: devRole.id, allow: [PermissionFlagsBits.ViewChannel] },
        ], 'Log semua ticket order masuk (khusus tim)');
        await buatChannelJikaBelumAda('🛡️┃mod-log', katTicket, [
          { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
          { id: adminRole.id, allow: [PermissionFlagsBits.ViewChannel] },
          { id: devRole.id, allow: [PermissionFlagsBits.ViewChannel] },
        ], 'Log pelanggaran spam & kata kasar otomatis (khusus tim)');

        // ---- 💬 KOMUNITAS ----
        await buatChannelJikaBelumAda('💬┃general-chat', katKomunitas, [], 'Ngobrol bebas seputar apa aja');
        await buatChannelJikaBelumAda('🖼️┃media-sharing', katKomunitas, [], 'Share screenshot project, meme, dll');
        await buatChannelJikaBelumAda('🎨┃portofolio', katKomunitas, readOnlyUntukSemua, 'Showcase hasil kerja & project selesai');
        await buatChannelJikaBelumAda('💡┃saran', katKomunitas, [], 'Kasih saran/masukan buat perkembangan jasa & server');
        await buatChannelJikaBelumAda('🎉┃event-giveaway', katKomunitas, readOnlyUntukSemua, 'Info giveaway & event seru');

        let voiceChat = guild.channels.cache.find((c) => c.name === '🔊┃voice-chat' && c.parentId === katKomunitas.id);
        if (!voiceChat) {
          voiceChat = await guild.channels.create({
            name: '🔊┃voice-chat',
            type: ChannelType.GuildVoice,
            parent: katKomunitas.id,
            permissionOverwrites: overwriteVerifiedOnly,
          });
        }

        // ---- 🆘 BANTUAN ----
        await buatChannelJikaBelumAda('🆘┃support', katBantuan, [], 'Tanya-tanya teknis sebelum order');
        await buatChannelJikaBelumAda('🐛┃laporan-bug', katBantuan, [], 'Laporkan bug produk yang sudah dibeli');

        return interaction.editReply(
          '✅ **Setup server lengkap selesai!**\n\n' +
            `👑 Role: ${verifiedRole} • ${adminRole} • ${devRole} • ${premiumRole} • ${customerRole}\n` +
            `📁 Kategori: **${katMulai.name}**, **${katInfo.name}**, **${katJasa.name}**, **${katTicket.name}**, **${katKomunitas.name}**, **${katBantuan.name}**\n\n` +
            '🔒 **Sistem verifikasi aktif** — member baru cuma bisa lihat kategori 🚀 MULAI DI SINI sampai mereka pencet tombol verifikasi di `✅┃verifikasi`. Setelah itu semua channel lain otomatis terbuka.\n\n' +
            '➡️ Langkah selanjutnya:\n' +
            '1. Jalankan `/produk` di channel **🛒┃produk-list** untuk tampilkan katalog\n' +
            '2. Isi channel `📜┃rules`, `👋┃welcome`, `💳┃info-pembayaran`, `📌┃cara-order`, `🎨┃portofolio` manual sesuai kebutuhan\n' +
            '3. Aktifkan di Server Settings agar member baru otomatis masuk tanpa role dulu, biar sistem verifikasi jalan maksimal'
        );
      } catch (err) {
        console.error(err);
        return interaction.editReply('❌ Setup gagal di tengah jalan. Pastikan role bot posisinya **paling atas** di Server Settings > Roles & bot punya izin **Administrator**.');
      }
    }

    // ---- /resetserver (owner only) — minta konfirmasi dulu ----
    if (commandName === 'resetserver') {
      if (interaction.user.id !== OWNER_ID) {
        return interaction.reply({ content: '❌ Hanya owner yang bisa menjalankan reset.', ephemeral: true });
      }

      const embed = brandedEmbed()
        .setTitle('⚠️ Konfirmasi Reset Server')
        .setColor('#ED4245')
        .setDescription(
          'Ini akan **menghapus permanen** semua role & channel yang dibuat oleh `/setupserver`:\n\n' +
            '👑 Role: Verified, Admin Jasa, Developer, Premium Customer, Customer\n' +
            '📁 Kategori: MULAI DI SINI, INFORMASI, JASA DEVELOPER, ORDER & TICKET, KOMUNITAS, BANTUAN (beserta semua channel & voice di dalamnya)\n\n' +
            '**Aksi ini tidak bisa dibatalkan.** Lanjutkan?'
        );

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('confirm_reset').setLabel('✅ Ya, Hapus Semua').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('cancel_reset').setLabel('❌ Batal').setStyle(ButtonStyle.Secondary)
      );

      return interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
    }

    // ---- /kontenserver (owner only) — isi konten default ke channel info ----
    if (commandName === 'kontenserver') {
      if (interaction.user.id !== OWNER_ID) {
        return interaction.reply({ content: '❌ Hanya owner yang bisa menjalankan ini.', ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: true });
      const guild = interaction.guild;

      const kirimKeChannel = async (namaChannel, embeds, components = []) => {
        const ch = guild.channels.cache.find((c) => c.name === namaChannel);
        if (!ch) return false;
        // Bersihkan pesan lama dari bot biar nggak dobel kalau command dijalankan ulang
        try {
          const pesanLama = await ch.messages.fetch({ limit: 20 });
          const pesanBot = pesanLama.filter((m) => m.author.id === client.user.id);
          if (pesanBot.size > 0) await ch.bulkDelete(pesanBot).catch(() => {});
        } catch (e) {}
        await ch.send({ embeds, components });
        return true;
      };

      const hasil = [];

      // ---- ✅ verifikasi ----
      hasil.push([
        '✅┃verifikasi',
        await kirimKeChannel(
          '✅┃verifikasi',
          [
            brandedEmbed()
              .setTitle('✅ Verifikasi Keanggotaan')
              .setColor('#3BA55D')
              .setDescription(
                'Selamat datang! Klik tombol di bawah ini untuk verifikasi diri.\n\n' +
                  'Setelah verifikasi, kamu akan otomatis mendapat akses ke seluruh channel server (info produk, komunitas, support, dll).'
              ),
          ],
          [
            new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId('btn_verify').setLabel('✅ Verifikasi Sekarang').setStyle(ButtonStyle.Success)
            ),
          ]
        ),
      ]);

      // ---- 👋 welcome ----
      hasil.push([
        '👋┃welcome',
        await kirimKeChannel('👋┃welcome', [
          brandedEmbed()
            .setTitle('👋 Selamat Datang!')
            .setColor('#57F287')
            .setDescription(
              'Halo, selamat datang di server **Jasa Developer Discord Bot**! 🎉\n\n' +
                'Di sini kamu bisa order pembuatan bot Discord custom, beli bot siap pakai, atau sekadar konsultasi seputar development.\n\n' +
                '📍 **Langkah awal:**\n' +
                '1️⃣ Verifikasi diri di `✅┃verifikasi`\n' +
                '2️⃣ Baca `📜┃rules` biar tahu aturan mainnya\n' +
                '3️⃣ Cek `🛒┃produk-list` buat lihat katalog\n' +
                '4️⃣ Order lewat `📌┃cara-order`\n\n' +
                'Selamat mengeksplor! 🚀'
            )
            .setFooter({ text: 'Tim kami siap bantu kapan aja' }),
        ]),
      ]);

      // ---- 📜 rules ----
      hasil.push([
        '📜┃rules',
        await kirimKeChannel('📜┃rules', [
          brandedEmbed()
            .setTitle('📜 Peraturan Server')
            .setColor('#ED4245')
            .setDescription(
              [
                '1️⃣ Saling menghormati sesama member & tim',
                '2️⃣ Dilarang spam, iklan, atau promosi jasa lain tanpa izin',
                '3️⃣ Transaksi hanya lewat sistem ticket resmi (`/order`), jangan transfer di luar itu',
                '4️⃣ DP/pembayaran mengikuti kesepakatan di ticket, cek `💳┃info-pembayaran`',
                '5️⃣ Dilarang share ulang source code tanpa izin developer',
                '6️⃣ Komplain/revisi disampaikan sopan lewat ticket, bukan DM personal',
                '7️⃣ Pelanggaran berat dapat berujung kick/ban tanpa peringatan',
              ].join('\n')
            )
            .setFooter({ text: 'Dengan bergabung, kamu dianggap setuju dengan aturan ini' }),
        ]),
      ]);

      // ---- 📌 cara-order ----
      hasil.push([
        '📌┃cara-order',
        await kirimKeChannel('📌┃cara-order', [
          brandedEmbed()
            .setTitle('📌 Cara Order')
            .setColor('#5865F2')
            .setDescription(
              [
                '**Step 1** — Cek katalog di `🛒┃produk-list` pakai command `/produk`',
                '**Step 2** — Klik tombol **🎫 Order Sekarang** (atau command `/order`)',
                '**Step 3** — Ticket privat otomatis dibuat, jelaskan kebutuhanmu: jenis produk, fitur tambahan, budget & deadline',
                '**Step 4** — Tim kami respon & diskusi detail + harga final',
                '**Step 5** — Lakukan pembayaran sesuai `💳┃info-pembayaran`',
                '**Step 6** — Proses pengerjaan dimulai, progress diupdate di ticket',
                '**Step 7** — Selesai! Jangan lupa kasih `/testimoni` ya 🙏',
              ].join('\n\n')
            ),
        ]),
      ]);

      // ---- 💳 info-pembayaran ----
      hasil.push([
        '💳┃info-pembayaran',
        await kirimKeChannel('💳┃info-pembayaran', [
          brandedEmbed()
            .setTitle('💳 Metode Pembayaran')
            .setColor('#FFD700')
            .setDescription(
              '⚠️ *Silakan sesuaikan bagian ini dengan metode pembayaran asli kamu (rekening/e-wallet/QRIS), ini cuma contoh placeholder.*\n\n' +
                '🏦 Transfer Bank — (isi nomor rekening & nama)\n' +
                '📱 E-Wallet (DANA/OVO/GoPay) — (isi nomor)\n' +
                '🔳 QRIS — (upload gambar QRIS di sini)\n\n' +
                '✅ Setelah transfer, kirim bukti pembayaran langsung di channel ticket order kamu.'
            ),
        ]),
      ]);

      // ---- ❓ faq ----
      hasil.push([
        '❓┃faq',
        await kirimKeChannel('❓┃faq', [
          brandedEmbed()
            .setTitle('❓ FAQ — Pertanyaan Umum')
            .setColor('#5865F2')
            .addFields(
              { name: 'Berapa lama pengerjaan bot?', value: 'Tergantung kompleksitas, biasanya 1-7 hari kerja. Estimasi pasti dibahas di ticket.' },
              { name: 'Apakah ada garansi?', value: 'Ya, garansi bug fix 30 hari dan free revisi minor 7 hari setelah selesai.' },
              { name: 'Apakah source code diberikan?', value: 'Bisa, tergantung paket yang dipilih. Bisa didiskusikan saat order.' },
              { name: 'Bagaimana cara bayar?', value: 'Cek channel `💳┃info-pembayaran` untuk metode yang tersedia.' },
              { name: 'Bisa custom fitur di luar katalog?', value: 'Sangat bisa! Jelaskan kebutuhanmu di ticket, nanti kami hitung estimasi harganya.' }
            ),
        ]),
      ]);

      // ---- 🔥 promo ----
      hasil.push([
        '🔥┃promo',
        await kirimKeChannel('🔥┃promo', [
          brandedEmbed()
            .setTitle('🔥 Promo & Diskon')
            .setColor('#ED4245')
            .setDescription(
              'Belum ada promo aktif saat ini. Pantau terus channel ini ya, promo & flash sale bakal diumumkan di sini! 🎉'
            ),
        ]),
      ]);

      // ---- 🎨 portofolio ----
      hasil.push([
        '🎨┃portofolio',
        await kirimKeChannel('🎨┃portofolio', [
          brandedEmbed()
            .setTitle('🎨 Portofolio')
            .setColor('#FFD700')
            .setDescription(
              'Belum ada project yang ditampilkan. Tim admin akan update showcase project yang sudah selesai dikerjakan di sini. 🛠️'
            ),
        ]),
      ]);

      const berhasil = hasil.filter(([, ok]) => ok).map(([nama]) => nama);
      const gagal = hasil.filter(([, ok]) => !ok).map(([nama]) => nama);

      return interaction.editReply(
        `✅ Konten berhasil dikirim ke: ${berhasil.map((n) => `\`${n}\``).join(', ') || '-'}\n` +
          (gagal.length ? `⚠️ Channel tidak ditemukan (lewati): ${gagal.map((n) => `\`${n}\``).join(', ')}` : 'Semua channel ketemu & terisi! 🎉')
      );
    }

    // ---- /confirmpayment (admin only, dipakai di dalam channel ticket) ----
    if (commandName === 'confirmpayment') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ content: '❌ Cuma admin yang bisa konfirmasi pembayaran.', ephemeral: true });
      }

      try {
        const { customerId, roleDitambahkan } = await konfirmasiPembayaran(
          interaction.channel,
          interaction.guild,
          interaction.user
        );

        const embedConfirm = brandedEmbed()
          .setTitle('✅ Pembayaran Dikonfirmasi!')
          .setColor('#57F287')
          .setDescription(
            `Pembayaran untuk <@${customerId}> sudah dikonfirmasi oleh ${interaction.user}.\n\n` +
              (roleDitambahkan ? '🙋 Role **Customer** otomatis diberikan.\n\n' : '') +
              'Terima kasih! Proses pengerjaan akan segera dimulai 🚀'
          )
          .setTimestamp();

        return interaction.reply({ embeds: [embedConfirm] });
      } catch (err) {
        console.error(err);
        return interaction.reply({
          content: `❌ Gagal konfirmasi pembayaran: ${err.message}`,
          ephemeral: true,
        });
      }
    }

    // ---- /addbadword (admin only) ----
    if (commandName === 'addbadword') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
        return interaction.reply({ content: '❌ Kamu tidak punya izin.', ephemeral: true });
      }
      const kata = interaction.options.getString('kata').toLowerCase().trim();
      const data = loadBadwords();
      if (data.includes(kata)) {
        return interaction.reply({ content: '⚠️ Kata itu sudah ada di filter.', ephemeral: true });
      }
      data.push(kata);
      saveBadwords(data);
      return interaction.reply({ content: '✅ Kata berhasil ditambahkan ke filter otomatis.', ephemeral: true });
    }

    // ---- /removebadword (admin only) ----
    if (commandName === 'removebadword') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
        return interaction.reply({ content: '❌ Kamu tidak punya izin.', ephemeral: true });
      }
      const kata = interaction.options.getString('kata').toLowerCase().trim();
      let data = loadBadwords();
      if (!data.includes(kata)) {
        return interaction.reply({ content: '⚠️ Kata itu tidak ada di filter.', ephemeral: true });
      }
      data = data.filter((k) => k !== kata);
      saveBadwords(data);
      return interaction.reply({ content: '✅ Kata berhasil dihapus dari filter.', ephemeral: true });
    }

    // ---- /listbadword (admin only) ----
    if (commandName === 'listbadword') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
        return interaction.reply({ content: '❌ Kamu tidak punya izin.', ephemeral: true });
      }
      const data = loadBadwords();
      return interaction.reply({
        content: `📋 Total kata terfilter: **${data.length}**\n||${data.join(', ') || '(kosong)'}||`,
        ephemeral: true,
      });
    }
  }

  // ----- BUTTON HANDLER -----
  if (interaction.isButton()) {
    if (interaction.customId === 'btn_order') {
      return buatTicket(interaction);
    }

    if (interaction.customId === 'btn_premium') {
      const embed = brandedEmbed()
        .setTitle('⭐ Fitur Premium yang Kami Tawarkan')
        .setColor('#FFD700')
        .setDescription(
          [
            '🚀 **Fast Response** — proses order direspon < 1 jam',
            '🛠️ **Free Revisi** — revisi minor gratis 7 hari',
            '🔒 **Source Code Aman** — kode rapi & terenkripsi jika diminta',
            '📦 **Hosting Setup Gratis** — bantuan setup 24/7 hosting',
            '🎁 **Garansi Bug Fix** — garansi perbaikan bug 30 hari',
            '💬 **Konsultasi Sepuasnya** — via ticket sebelum & sesudah order',
          ].join('\n')
        );
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (interaction.customId === 'btn_close_ticket') {
      await interaction.reply('🔒 Ticket ditutup oleh ' + interaction.user.username);
      setTimeout(() => interaction.channel.delete().catch(() => {}), 5000);
    }

    if (interaction.customId === 'btn_confirm_payment') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ content: '❌ Cuma admin yang bisa konfirmasi pembayaran.', ephemeral: true });
      }

      try {
        const { customerId, roleDitambahkan } = await konfirmasiPembayaran(
          interaction.channel,
          interaction.guild,
          interaction.user
        );

        const embedConfirm = brandedEmbed()
          .setTitle('✅ Pembayaran Dikonfirmasi!')
          .setColor('#57F287')
          .setDescription(
            `Pembayaran untuk <@${customerId}> sudah dikonfirmasi oleh ${interaction.user}.\n\n` +
              (roleDitambahkan ? '🙋 Role **Customer** otomatis diberikan.\n\n' : '') +
              'Terima kasih! Proses pengerjaan akan segera dimulai 🚀'
          )
          .setTimestamp();

        await interaction.reply({ embeds: [embedConfirm] });

        // Disable tombol biar nggak keklik dobel
        const oldRow = interaction.message.components[0];
        if (oldRow) {
          const disabledRow = new ActionRowBuilder().addComponents(
            oldRow.components.map((btn) => ButtonBuilder.from(btn).setDisabled(true))
          );
          await interaction.message.edit({ components: [disabledRow] }).catch(() => {});
        }
      } catch (err) {
        console.error(err);
        return interaction.reply({
          content: `❌ Gagal konfirmasi pembayaran: ${err.message}`,
          ephemeral: true,
        });
      }
    }

    if (interaction.customId === 'btn_verify') {
      const verifiedRole = interaction.guild.roles.cache.find((r) => r.name === '✅ Verified');
      if (!verifiedRole) {
        return interaction.reply({ content: '❌ Role Verified belum ada. Jalankan `/setupserver` dulu.', ephemeral: true });
      }
      if (interaction.member.roles.cache.has(verifiedRole.id)) {
        return interaction.reply({ content: '✅ Kamu sudah terverifikasi sebelumnya.', ephemeral: true });
      }
      try {
        await interaction.member.roles.add(verifiedRole);
        return interaction.reply({ content: '🎉 Verifikasi berhasil! Sekarang kamu bisa akses semua channel server.', ephemeral: true });
      } catch (err) {
        console.error(err);
        return interaction.reply({ content: '❌ Gagal memberi role. Pastikan role bot ada di atas role Verified.', ephemeral: true });
      }
    }

    if (interaction.customId === 'cancel_reset') {
      return interaction.update({ content: '✅ Reset dibatalkan.', embeds: [], components: [] });
    }

    if (interaction.customId === 'confirm_reset') {
      if (interaction.user.id !== OWNER_ID) {
        return interaction.reply({ content: '❌ Hanya owner yang bisa konfirmasi ini.', ephemeral: true });
      }

      await interaction.update({ content: '⏳ Menghapus role & channel...', embeds: [], components: [] });
      const guild = interaction.guild;

      const namaRole = ['✅ Verified', '🛠️ Admin Jasa', '🔧 Developer', '💎 Premium Customer', '🙋 Customer'];
      const namaKategori = ['🚀 MULAI DI SINI', '📢 INFORMASI', '🛒 JASA DEVELOPER', '🎫 ORDER & TICKET', '💬 KOMUNITAS', '🆘 BANTUAN'];

      try {
        // Hapus channel di dalam tiap kategori, lalu kategorinya
        for (const namaKat of namaKategori) {
          const kategori = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === namaKat);
          if (kategori) {
            const childChannels = guild.channels.cache.filter((c) => c.parentId === kategori.id);
            for (const [, ch] of childChannels) {
              await ch.delete().catch(() => {});
            }
            await kategori.delete().catch(() => {});
          }
        }

        // Hapus role
        for (const nama of namaRole) {
          const role = guild.roles.cache.find((r) => r.name === nama);
          if (role) await role.delete().catch(() => {});
        }

        return interaction.followUp({ content: '✅ Semua role & channel hasil `/setupserver` berhasil dihapus.', ephemeral: true });
      } catch (err) {
        console.error(err);
        return interaction.followUp({ content: '❌ Ada error saat menghapus. Cek izin bot & log console.', ephemeral: true });
      }
    }
  }
});

// ================= FUNGSI TICKET =================
async function buatTicket(interaction) {
  const guild = interaction.guild;
  const existing = guild.channels.cache.find(
    (c) => c.name === `order-${interaction.user.username}`.toLowerCase()
  );

  if (existing) {
    return interaction.reply({
      content: `❗ Kamu sudah punya ticket aktif di ${existing}`,
      ephemeral: true,
    });
  }

  const channel = await guild.channels.create({
    name: `order-${interaction.user.username}`,
    type: ChannelType.GuildText,
    topic: `customerId:${interaction.user.id} | status:belum_bayar`,
    permissionOverwrites: [
      { id: guild.roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: interaction.user.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
      },
      {
        id: OWNER_ID,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
      },
    ],
  });

  const embed = brandedEmbed()
    .setTitle('🎫 Ticket Order Baru')
    .setColor('#57F287')
    .setDescription(
      `Halo <@${interaction.user.id}>, terima kasih sudah order!\n\n` +
        '📝 Mohon jelaskan:\n' +
        '1️⃣ Jenis produk/jasa yang diinginkan\n' +
        '2️⃣ Fitur tambahan (jika ada)\n' +
        '3️⃣ Budget & deadline\n\n' +
        'Setelah deal harga, silakan transfer sesuai `💳┃info-pembayaran` lalu kirim bukti transfer di sini. Admin akan konfirmasi pembayaran kamu 🙌'
    )
    .addFields({ name: '📌 Status Pembayaran', value: '⏳ Belum Dikonfirmasi' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_confirm_payment')
      .setLabel('✅ Konfirmasi Pembayaran')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('btn_close_ticket')
      .setLabel('🔒 Tutup Ticket')
      .setStyle(ButtonStyle.Danger)
  );

  await channel.send({ content: `<@${interaction.user.id}> <@${OWNER_ID}>`, embeds: [embed], components: [row] });

  return interaction.reply({
    content: `✅ Ticket berhasil dibuat di ${channel}`,
    ephemeral: true,
  });
}

// ================= FUNGSI KONFIRMASI PEMBAYARAN =================
async function konfirmasiPembayaran(channel, guild, executor) {
  const topic = channel.topic || '';
  const match = topic.match(/customerId:(\d+)/);
  if (!match) {
    throw new Error('Channel ini bukan ticket order yang valid (topic tidak punya data customer).');
  }
  const customerId = match[1];

  const member = await guild.members.fetch(customerId);
  const customerRole = guild.roles.cache.find((r) => r.name === '🙋 Customer');
  let roleDitambahkan = false;

  if (customerRole && !member.roles.cache.has(customerRole.id)) {
    await member.roles.add(customerRole);
    roleDitambahkan = true;
  }

  // Update topic biar status kebaca kalau dicek lagi
  await channel.setTopic(`customerId:${customerId} | status:sudah_bayar`).catch(() => {});

  // Log ke channel order-log
  const logChannel = guild.channels.cache.find((c) => c.name === '📋┃order-log');
  if (logChannel) {
    const embedLog = brandedEmbed()
      .setTitle('💰 Pembayaran Dikonfirmasi')
      .setColor('#FFD700')
      .addFields(
        { name: 'Customer', value: `<@${customerId}>`, inline: true },
        { name: 'Dikonfirmasi Oleh', value: `${executor}`, inline: true },
        { name: 'Channel', value: `${channel}`, inline: true },
        { name: 'Role Customer', value: roleDitambahkan ? '✅ Baru diberikan' : 'ℹ️ Sudah punya sebelumnya', inline: false }
      )
      .setTimestamp();
    logChannel.send({ embeds: [embedLog] }).catch(() => {});
  }

  return { customerId, roleDitambahkan };
}

client.login(TOKEN);
