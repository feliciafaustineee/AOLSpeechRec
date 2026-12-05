// Konfigurasi warna & font Tailwind. Harus dimuat SETELAH CDN Tailwind (yang membuat objek `tailwind`).

tailwind.config = {
    theme: {
        extend: {
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
                display: ['Plus Jakarta Sans', 'sans-serif'],
            },
            colors: {
                mint: { DEFAULT: '#0ABAB5', dark: '#089692', light: '#E6F8F7', border: '#B2ECEA' }
            }
        }
    }
}
