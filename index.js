const express = require('express');
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static('public'));

let sock = null;
let isConnected = false;
let currentPairingCode = null;
let phoneNumberForPairing = null;

// Default pesan
const defaultMessage = `Assalamu'alaikum,

Allah ﷻ berfirman:

وَمِنَ النَّاسِ مَنْ يُعْجِبُكَ قَوْلُهُ فِي الْحَيَاةِ الدُّنْيَا وَيُشْهِدُ اللَّهَ عَلَىٰ مَا فِي قَلْبِهِ وَهُوَ أَلَدُّ الْخِصَامِ

"Dan di antara manusia ada orang yang ucapannya tentang kehidupan dunia menarik hatimu, dan dia bersaksi kepada Allah atas apa yang ada dalam hatinya, padahal dia adalah penentang yang paling keras." (QS. Al-Baqarah: 204)

إِنَّ الْمُنَافِقِينَ يُخَادِعُونَ اللَّهَ وَهُوَ خَادِعُهُمْ

"Sesungguhnya orang-orang munafik itu hendak menipu Allah, tetapi Allahlah yang menipu mereka." (QS. An-Nisa: 142)

Semoga Allah memberikan hidayah dan melindungi kita dari segala tipu daya.

`;

async function connectToWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

  sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,   // Matikan QR karena pakai pairing code
    logger: undefined,
  });

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        setTimeout(connectToWhatsApp, 5000);
      }
    } else if (connection === 'open') {
      console.log('✅ WhatsApp berhasil terhubung!');
      isConnected = true;
      currentPairingCode = null;
    }
  });

  sock.ev.on('creds.update', saveCreds);
}

// Endpoint untuk request pairing code
app.post('/request-pairing', async (req, res) => {
  if (!sock) {
    return res.status(400).json({ success: false, message: 'Socket belum siap' });
  }

  const { phoneNumber } = req.body; // contoh: 6281234567890

  if (!phoneNumber) {
    return res.status(400).json({ success: false, message: 'Nomor WhatsApp wajib diisi' });
  }

  try {
    // Format E.164 tanpa +
    let formatted = phoneNumber.replace(/[^0-9]/g, '');
    if (formatted.startsWith('0')) formatted = '62' + formatted.slice(1);
    if (!formatted.startsWith('62')) formatted = '62' + formatted;

    const code = await sock.requestPairingCode(formatted);
    currentPairingCode = code;
    phoneNumberForPairing = formatted;

    res.json({
      success: true,
      pairingCode: code,
      message: 'Pairing code berhasil dibuat. Masukkan kode ini di WhatsApp → Linked Devices → Link with phone number instead'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'Gagal generate pairing code: ' + err.message });
  }
});

app.post('/send', async (req, res) => {
  if (!sock || !isConnected) {
    return res.status(400).json({ success: false, message: 'WhatsApp belum terhubung. Generate pairing code dulu.' });
  }

  const { numbers, message = defaultMessage } = req.body;

  if (!numbers || !Array.isArray(numbers) || numbers.length === 0) {
    return res.status(400).json({ success: false, message: 'Masukkan minimal 1 nomor' });
  }

  const results = [];

  for (const num of numbers) {
    try {
      let clean = num.toString().replace(/[^0-9]/g, '');
      if (clean.startsWith('0')) clean = '62' + clean.slice(1);
      if (!clean.startsWith('62')) clean = '62' + clean;

      const jid = clean + '@s.whatsapp.net';

      await sock.sendMessage(jid, { text: message });
      results.push({ number: num, status: 'success' });

      await new Promise(r => setTimeout(r, 1800));
    } catch (err) {
      results.push({ number: num, status: 'failed', error: err.message });
    }
  }

  res.json({
    success: true,
    message: `${results.filter(r => r.status === 'success').length} dari ${numbers.length} pesan berhasil dikirim.`,
    results
  });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, async () => {
  console.log(`🚀 Server berjalan di port ${PORT}`);
  console.log('Menghubungkan ke WhatsApp...');
  await connectToWhatsApp();
});

console.log('Credit: Dibuat oleh Fabian');