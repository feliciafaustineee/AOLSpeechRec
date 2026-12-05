
const STAGES = [
    { name: "Menyambut & Melayani", desc: "Menjawab pertanyaan harga dan ketersediaan barang.",
      items: ["How much is this?", "Please wait a moment", "I don't have that", "Sold out"] },
    { name: "Pembayaran", desc: "Mengarahkan pembeli membayar tunai, kartu, atau QRIS.",
      items: ["Please pay with cash", "Please pay with card", "Please scan the QR code"] },
    { name: "Penutup Transaksi", desc: "Menawarkan tas, memberi kembalian, dan berterima kasih.",
      items: ["Do you need a bag?", "Here is your change", "Thank you very much"] },
];
const TIPS = {
    "Please pay with cash": "Bunyi akhir 'cash' /kæʃ/ adalah 'sy', bukan 's'.",
    "Please pay with card": "Akhiri 'card' dengan bunyi 'd' yang jelas supaya tidak terdengar seperti 'cash'. Ucapkan card seperti khard, keluar anginnya (ada h).",
    "Please scan the QR code": "Ucapkan 'Q R' sebagai 'kyu ar', dan 'the' dengan ujung lidah di antara gigi.",
    "I don't have that": "Bunyi 't' pada 'don't' dan 'that' jangan hilang; 'have' memakai 'v', bukan 'p'.",
    "Sold out": "Sambungkan menjadi 'sol-daut'; 'sold' memakai bunyi /oʊ/ ('ou').",
    "How much is this?": "'much' /mʌtʃ/ terdengar seperti 'mac'; 'this' dengan lidah di antara gigi.",
    "Thank you very much": "'th' pada 'thank': lidah di antara gigi. 'very' memakai 'v' (gigi atas menyentuh bibir bawah).",
    "Please wait a moment": "Sambungkan 'wait a' menjadi 'wei-ta'; tekanan pada 'MO-ment'.",
    "Do you need a bag?": "'need' dengan 'i' panjang; 'bag' /bæg/ dengan bunyi 'e' yang lebar.",
    "Here is your change": "'change' /tʃeɪndʒ/ terdengar 'ceinj', bukan 'cang'.",
};
const SCENARIOS = [
    { q: "Can I pay with my credit card here?", qid: "Bisakah saya bayar pakai kartu kredit?", ok: "Please pay with card", bad: "Sold out" },
    { q: "Do you accept QRIS? I have the app.", qid: "Apakah menerima QRIS? Saya punya aplikasinya.", ok: "Please scan the QR code", bad: "Do you need a bag?" },
    { q: "I only have cash. Is that okay?", qid: "Saya hanya punya uang tunai. Boleh?", ok: "Please pay with cash", bad: "Please scan the QR code" },
    { q: "Do you have this shirt in green?", qid: "Ada kaos ini warna hijau?", ok: "I don't have that", bad: "Here is your change" },
    { q: "Are the mango chips still available?", qid: "Keripik mangganya masih ada?", ok: "Sold out", bad: "Thank you very much" },
    { q: "Could you check if there's a size L?", qid: "Bisa dicek apakah ada ukuran L?", ok: "Please wait a moment", bad: "Please pay with card" },
    { q: "I'll take these three, please.", qid: "Saya ambil tiga ini.", ok: "Do you need a bag?", bad: "I don't have that" },
    { q: "Here's one hundred thousand rupiah.", qid: "Ini seratus ribu rupiah.", ok: "Here is your change", bad: "Please wait a moment" },
    { q: "Thanks a lot, your shop is lovely!", qid: "Terima kasih, toko Anda bagus sekali!", ok: "Thank you very much", bad: "Please pay with cash" },
];
