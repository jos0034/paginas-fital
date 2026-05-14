#!/bin/bash
# FitalPay Universal Restore Script
# Restaura cualquiera de los backups (#1 bridge/valentina/fitalday o #2 funnels/miniverse/etc)
# detectando automáticamente qué contiene el folder.
#
# Uso:
#   bash restore.sh /ruta/al/folder/extraido/del/backup
#
# Ejemplo:
#   tar -xzf restore-2026-05-08.tar.gz
#   bash restore.sh ./restore-2026-05-08-165002/

set -uo pipefail

BAK_DIR="${1:-}"
LOG=/var/log/fitalpay-restore-$(date +%Y%m%d-%H%M%S).log

# === Helpers ===
log() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
err() { echo "[$(date +%H:%M:%S)] ERROR: $*" | tee -a "$LOG" >&2; }
ok()  { echo "[$(date +%H:%M:%S)] ✓ $*" | tee -a "$LOG"; }

# === Pre-flight ===
if [ -z "$BAK_DIR" ]; then
  echo "Uso: bash restore.sh <ruta-al-folder-extraido>"
  echo ""
  echo "Ejemplo:"
  echo "  tar -xzf restore-2026-05-08.tar.gz"
  echo "  bash restore.sh ./restore-2026-05-08-165002/"
  exit 1
fi

if [ ! -d "$BAK_DIR" ]; then
  err "Directorio no existe: $BAK_DIR"
  exit 1
fi

if [ "$EUID" -ne 0 ]; then
  err "Debe ejecutarse como root"
  exit 1
fi

BAK_DIR=$(realpath "$BAK_DIR")
log "Backup dir: $BAK_DIR"
log "Log file: $LOG"

# Verificar dependencias
log ""
log "=== Verificando dependencias ==="
MISSING=()
for cmd in node npm pm2 nginx pg_restore createdb dropdb psql; do
  if ! command -v $cmd &>/dev/null; then
    MISSING+=("$cmd")
  fi
done
if [ ${#MISSING[@]} -gt 0 ]; then
  err "Faltan: ${MISSING[*]}"
  log ""
  log "Instalar primero:"
  log "  apt update && apt install -y nodejs npm nginx postgresql"
  log "  npm install -g pm2"
  exit 1
fi
ok "Todas las dependencias instaladas"

# Mostrar qué va a restaurar
log ""
log "=== Contenido del backup detectado ==="
ls -lh "$BAK_DIR" | grep -vE "^total|^d" | tee -a "$LOG"
log ""

read -p "Proceder con la restauración? (escribe 'si' para continuar): " CONFIRM
if [ "$CONFIRM" != "si" ]; then
  log "Cancelado por usuario"
  exit 0
fi

# ============================================================
# PASO 1: Extraer tarballs
# ============================================================
log ""
log "=== PASO 1: Extrayendo tarballs ==="

for tar_file in "$BAK_DIR"/*.tar.gz; do
  [ -f "$tar_file" ] || continue
  fname=$(basename "$tar_file")

  case "$fname" in
    fitalday.tar.gz)
      log "Extrayendo $fname → /root/"
      tar -xzf "$tar_file" -C /root/
      ok "$fname extraído"
      ;;
    ssl-certs.tar.gz)
      log "Extrayendo $fname → / (certs SSL)"
      tar -xzf "$tar_file" -C /
      ok "$fname extraído"
      ;;
    bridge.tar.gz|valentina.tar.gz|funnel-*.tar.gz|linkedin-bot.tar.gz|fital-miniverse.tar.gz)
      log "Extrayendo $fname → /opt/"
      tar -xzf "$tar_file" -C /opt/
      ok "$fname extraído"
      ;;
    *)
      log "Desconocido (skip): $fname"
      ;;
  esac
done

# ============================================================
# PASO 2: Restaurar PostgreSQL dumps
# ============================================================
log ""
log "=== PASO 2: Restaurando bases de datos PostgreSQL ==="

restore_postgres() {
  local dump="$1"
  local dbname=$(basename "$dump" .dump)
  local env_file=""

  case "$dbname" in
    valentina_db) env_file="/opt/valentina/.env" ;;
    fitalday_db) env_file="/root/FitalDay/backend/.env" ;;
    candy_db) env_file="" ;;  # Sin código, sin .env
  esac

  # Extraer credenciales del .env si existe
  local user="postgres"
  local pass=""
  if [ -n "$env_file" ] && [ -f "$env_file" ]; then
    local db_url=$(grep -E "^DATABASE_URL=" "$env_file" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'")
    if [ -n "$db_url" ]; then
      user=$(echo "$db_url" | sed -nE 's|.*://([^:]+):.*|\1|p')
      pass=$(echo "$db_url" | sed -nE 's|.*://[^:]+:([^@]+)@.*|\1|p')
      log "  $dbname: user $user del .env"
    fi
  fi

  # Crear user si no existe
  if [ -n "$user" ] && [ "$user" != "postgres" ]; then
    if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$user'" | grep -q 1; then
      log "  Creando user PostgreSQL: $user"
      sudo -u postgres psql -c "CREATE USER $user WITH PASSWORD '$pass';" >> "$LOG" 2>&1
    fi
  fi

  # Drop + recreate database
  if sudo -u postgres psql -lqt | cut -d \| -f 1 | grep -qw "$dbname"; then
    log "  $dbname existe, dropeando para restaurar limpio"
    sudo -u postgres dropdb "$dbname" 2>>"$LOG" || true
  fi

  log "  Creando $dbname (owner: $user)"
  sudo -u postgres createdb -O "$user" "$dbname" 2>>"$LOG" || sudo -u postgres createdb "$dbname"

  log "  Restaurando dump..."
  sudo -u postgres pg_restore -d "$dbname" --no-owner --role="$user" "$dump" >>"$LOG" 2>&1 || true

  local count=$(sudo -u postgres psql -d "$dbname" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';" 2>/dev/null | tr -d ' ')
  ok "  $dbname restaurado ($count tablas)"
}

for dump in "$BAK_DIR"/*.dump; do
  [ -f "$dump" ] || continue
  restore_postgres "$dump"
done

# ============================================================
# PASO 3: Instalar dependencias Node (npm ci)
# ============================================================
log ""
log "=== PASO 3: Instalando dependencias Node ==="

INSTALL_DIRS=(
  /opt/bridge
  /opt/valentina
  /opt/funnel-pagos
  /opt/funnel-tokeniza
  /opt/funnel-patrimonio
  /opt/funnel-tarjeta
  /opt/funnel-cobros
  /opt/funnel-eternova
  /opt/linkedin-bot
  /opt/fital-miniverse
  /root/FitalDay/backend
)

for d in "${INSTALL_DIRS[@]}"; do
  if [ -f "$d/package.json" ]; then
    log "npm ci en $d (silenciado, puede tardar)..."
    if [ -f "$d/package-lock.json" ]; then
      (cd "$d" && npm ci --silent --no-audit --no-fund >>"$LOG" 2>&1) && ok "$d listo" || err "Falló npm ci en $d (revisa $LOG)"
    else
      (cd "$d" && npm install --silent --no-audit --no-fund >>"$LOG" 2>&1) && ok "$d listo (sin lockfile)" || err "Falló npm install en $d"
    fi
  fi
done

# Playwright para LinkedIn bot
if [ -f /opt/linkedin-bot/package.json ] && grep -q "playwright" /opt/linkedin-bot/package.json; then
  log "Instalando navegadores Playwright..."
  (cd /opt/linkedin-bot && npx playwright install chromium >>"$LOG" 2>&1) && ok "Playwright OK"
fi

# ============================================================
# PASO 4: Configurar nginx
# ============================================================
log ""
log "=== PASO 4: Configurando nginx ==="

if [ -d "$BAK_DIR/nginx" ]; then
  for cfg in "$BAK_DIR/nginx"/*; do
    [ -f "$cfg" ] || continue
    fname=$(basename "$cfg")

    if [ "$fname" = "security-headers.conf" ]; then
      cp "$cfg" /etc/nginx/snippets/
      ok "Snippet security-headers instalado"
    else
      cp "$cfg" /etc/nginx/sites-available/"$fname"
      ln -sf /etc/nginx/sites-available/"$fname" /etc/nginx/sites-enabled/"$fname"
      ok "Vhost $fname configurado"
    fi
  done

  log "Probando config nginx..."
  if nginx -t >>"$LOG" 2>&1; then
    systemctl reload nginx
    ok "nginx recargado"
  else
    err "nginx config tiene errores — NO se recargó. Revisa: nginx -t"
  fi
else
  log "Sin folder nginx/ en backup, skipping"
fi

# ============================================================
# PASO 5: Iniciar servicios PM2
# ============================================================
log ""
log "=== PASO 5: Iniciando servicios PM2 ==="

PM2_DIRS=(
  /opt/bridge
  /opt/valentina
  /opt/funnel-pagos
  /opt/funnel-tokeniza
  /opt/funnel-patrimonio
  /opt/funnel-tarjeta
  /opt/funnel-cobros
  /opt/funnel-eternova
  /opt/linkedin-bot
  /root/FitalDay/backend
)

for d in "${PM2_DIRS[@]}"; do
  if [ -f "$d/ecosystem.config.js" ]; then
    log "PM2 start en $d"
    pm2 start "$d/ecosystem.config.js" >>"$LOG" 2>&1 || true
  fi
done

# Miniverse — systemd (no PM2 para el server, sí PM2 para el director)
if [ -d /opt/fital-miniverse ]; then
  if [ -f /opt/fital-miniverse/miniverse.service ]; then
    cp /opt/fital-miniverse/miniverse.service /etc/systemd/system/
    systemctl daemon-reload
    systemctl enable miniverse >>"$LOG" 2>&1
    systemctl start miniverse >>"$LOG" 2>&1 || true
    ok "Miniverse systemd iniciado"
  fi
  if [ -f /opt/fital-miniverse/director.js ]; then
    pm2 start /opt/fital-miniverse/director.js --name miniverse-director >>"$LOG" 2>&1 || true
  fi
fi

pm2 save >>"$LOG" 2>&1

# ============================================================
# PASO 6: Verificación final
# ============================================================
log ""
log "=== PASO 6: Verificación ==="
log ""
log "PM2 status:"
pm2 list 2>&1 | tee -a "$LOG"

log ""
log "Health checks (HTTP local, sin DNS):"
for port in 3001 3002 3003 3004 3005 3006 3007 3008 3010 3011; do
  status=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://127.0.0.1:$port/ 2>/dev/null || echo "---")
  log "  127.0.0.1:$port → $status"
done

# ============================================================
# Resumen final
# ============================================================
log ""
log "=========================================="
log "RESTAURACIÓN TERMINADA"
log "=========================================="
log ""
log "Lo que SÍ se hizo automáticamente:"
log "  ✓ Tarballs extraídos a /opt/ y /root/"
log "  ✓ Bases de datos PostgreSQL restauradas"
log "  ✓ npm ci en cada servicio"
log "  ✓ Nginx vhosts y snippet copiados, recargado"
log "  ✓ Servicios PM2 iniciados"
log "  ✓ Miniverse systemd habilitado"
log ""
log "Lo que TIENES que hacer manualmente:"
log "  1. DNS: apuntar dominios a IP de este VPS nuevo"
log "  2. SSL certs: si dominios SÍ resuelven aquí, ya están en /etc/letsencrypt/"
log "     Si NO resuelven aún, después de cambiar DNS:"
log "       certbot --nginx -d <dominio>"
log "  3. Webhooks externos: Gupshup, Slack, Meta — actualizar URLs"
log "  4. Firewall del proveedor cloud: abrir 80, 443, 22022"
log "  5. Verificar PM2 al boot:"
log "       pm2 startup && pm2 save"
log ""
log "Si algo falló, revisa el log completo:"
log "  $LOG"
log ""
log "Verificación pública (cuando DNS esté listo):"
log '  for d in pagos.fital.xyz tokeniza.fital.xyz patrimonio.fital.xyz \'
log '           tarjeta.fital.xyz cobros.fital.xyz eternova.life \'
log '           bot.fital.xyz cmo.fital.xyz day.fital.xyz \'
log '           link.fital.xyz miniverse.fital.xyz; do'
log '    echo "$d: $(curl -sIk https://$d/ -o /dev/null -w '"'"'%{http_code}'"'"')"'
log '  done'
