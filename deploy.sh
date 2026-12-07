set -euo pipefail

SUB="${1:?SUBDOMAIN kosong}"; TOKEN="${2:?TOKEN kosong}"; EMAIL="${3:?EMAIL kosong}"
DOMAIN="$SUB.duckdns.org"
HOME_U=/home/umkm
APP=$HOME_U/aol_v2

echo "== 1/9 Paket sistem"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y python3-venv python3-pip python3-tk libportaudio2 nginx certbot python3-certbot-nginx ufw curl

echo "== 2/9 Swap 1 GB (jaga-jaga RAM 1 GB)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== 3/9 User & kode"
id umkm >/dev/null 2>&1 || adduser --disabled-password --gecos "" umkm
if [ -f /root/aol.tgz ]; then
  [ -f "$APP/results/umkmspeak.db" ] && cp "$APP/results/umkmspeak.db" /root/umkmspeak.db.bak
  tar -xzf /root/aol.tgz -C "$HOME_U"
  [ -f /root/umkmspeak.db.bak ] && mkdir -p "$APP/results" && cp /root/umkmspeak.db.bak "$APP/results/umkmspeak.db"
fi
[ -d "$APP" ] || { echo "Folder $APP tidak ada. Upload aol.tgz dulu."; exit 1; }
mkdir -p "$APP/results"
chown -R umkm:umkm "$HOME_U"

echo "== 4/9 Python venv"
sudo -u umkm bash -c "cd $APP && python3 -m venv venv && venv/bin/pip install -q --upgrade pip && venv/bin/pip install -q numpy numba vosk pyttsx3 sounddevice"

echo "== 5/9 Uji import (cari paket yang kurang)"
sudo -u umkm bash -c "cd $APP && venv/bin/python -c 'import web_app; print(\"import OK\")'"
sudo -u umkm bash -c "cd $APP && venv/bin/python -c 'import os; from app import MODEL_DIR, SCORER_PATH; assert os.path.isdir(MODEL_DIR), MODEL_DIR; assert os.path.isfile(SCORER_PATH), SCORER_PATH; print(\"model & scorer OK\")'"

echo "== 6/9 Service systemd (hidup otomatis tiap server menyala)"
cat > /etc/systemd/system/umkm.service <<EOF
[Unit]
Description=UMKMSpeak
After=network.target

[Service]
User=umkm
WorkingDirectory=$APP
Environment=PYTHONUNBUFFERED=1
Environment=NUMBA_CACHE_DIR=$HOME_U/.numba_cache
ExecStart=$APP/venv/bin/python web_app.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now umkm

echo "== 7/9 DuckDNS (update IP otomatis tiap 5 menit & saat boot)"
umask 077
echo "DUCK_SUB=$SUB"   >  /etc/duckdns.env
echo "DUCK_TOKEN=$TOKEN" >> /etc/duckdns.env
umask 022
cat > /usr/local/bin/duckdns-update.sh <<'EOF'
#!/usr/bin/env bash
. /etc/duckdns.env
curl -s "https://www.duckdns.org/update?domains=${DUCK_SUB}&token=${DUCK_TOKEN}&ip=" >/var/log/duckdns.last
EOF
chmod 755 /usr/local/bin/duckdns-update.sh
cat > /etc/cron.d/duckdns <<'EOF'
@reboot root sleep 20 && /usr/local/bin/duckdns-update.sh
*/5 * * * * root /usr/local/bin/duckdns-update.sh
EOF
/usr/local/bin/duckdns-update.sh
echo "Balasan DuckDNS: $(cat /var/log/duckdns.last)   (harus 'OK')"
for i in $(seq 1 30); do getent hosts "$DOMAIN" >/dev/null && break; sleep 2; done

echo "== 8/9 nginx + HTTPS"
cat > /etc/nginx/sites-available/umkm <<'EOF'
server {
    listen 80;
    server_name __DOMAIN__;
    client_max_body_size 5m;
    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 60s;
    }
}
EOF
sed -i "s/__DOMAIN__/$DOMAIN/" /etc/nginx/sites-available/umkm
ln -sf /etc/nginx/sites-available/umkm /etc/nginx/sites-enabled/umkm
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos -n --redirect

echo "== 9/9 Firewall"
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable

echo
echo "SELESAI. Buka https://$DOMAIN"
echo "Log aplikasi: journalctl -u umkm -f   |  restart: systemctl restart umkm"