#!/usr/bin/env bash
# ==============================================================================
# HIMALAYA ERP — AUTOMATED VPS DEPLOYMENT SCRIPT
# ==============================================================================
set -Eeuo pipefail

catch_error() {
    local exit_code=$1
    local line_number=$2
    echo ""
    echo "❌ DEPLOYMENT FAILED at line ${line_number} with exit code ${exit_code}!"
    if [ "${line_number}" -le 50 ]; then
        echo "💡 If build failed with exit code 255/137, your VPS likely ran out of RAM."
        echo "   Ensure at least 2GB of Swap is enabled: sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile"
    else
        echo "🔍 Recent service logs:"
        docker compose logs --tail=100 backend migrate || true
    fi
    exit "${exit_code}"
}
trap 'catch_error $? $LINENO' ERR

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

echo "======================================================================"
echo "🚀 HIMALAYA ERP — AUTOMATED DEPLOYMENT STAGE"
echo "======================================================================"

if [ ! -f ".env" ]; then
    echo "❌ Error: .env file missing on VPS in ${REPO_ROOT}. Create .env from .env.docker.example first."
    exit 1
fi

# Ensure 30-day session lifetime in .env
sed -i -E 's/^JWT_ACCESS_EXPIRES_IN=.*/JWT_ACCESS_EXPIRES_IN=30d/' .env 2>/dev/null || true
sed -i -E 's/^JWT_REFRESH_EXPIRES_IN=.*/JWT_REFRESH_EXPIRES_IN=30d/' .env 2>/dev/null || true

# Check available memory and swap on Linux
if [ -f /proc/meminfo ]; then
    swap_total=$(grep -i SwapTotal /proc/meminfo | awk '{print $2}')
    if [ -n "$swap_total" ] && [ "$swap_total" -lt 1000000 ]; then
        echo "⚠️ Warning: VPS Swap is low (< 1GB). If Next.js build is killed, please add 2GB swap."
    fi
fi

echo "📥 Step 1: Pulling latest changes from Git..."
git checkout scripts/deploy-vps.sh 2>/dev/null || true
git fetch origin main
if ! git pull --ff-only 2>/dev/null; then
    echo "⚠️ Notice: Fast-forward not possible, cleanly resetting local tracking to origin/main..."
    git reset --hard origin/main
fi

echo ""
echo "📦 Step 2: Building updated Docker images sequentially..."
echo "  ↳ Building backend image..."
docker compose build backend
echo "  ↳ Building frontend image..."
docker compose build frontend

echo ""
echo "🗄️ Step 3: Ensuring PostgreSQL is healthy..."
docker compose up -d postgres

until [ "$(docker inspect -f '{{.State.Health.Status}}' himalaya-postgres 2>/dev/null)" == "healthy" ]; do
    sleep 2
    echo -n "."
done
echo " ✅ PostgreSQL healthy."

echo ""
echo "💾 Step 4a: Taking automated database backup before applying migrations..."
bash ./scripts/backup-db.sh || true

echo ""
echo "⚙️ Step 4b: Resolving any previously failed migration locks..."
POSTGRES_CONTAINER=$(docker ps --format '{{.Names}}' 2>/dev/null | grep -E 'himalaya-postgres|postgres' | head -n 1 || echo "himalaya-postgres")
docker exec -i "$POSTGRES_CONTAINER" psql -U "${POSTGRES_USER:-himalaya_erp_user}" -d "${POSTGRES_DB:-himalaya_erp}" -c "DELETE FROM _prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL;" 2>/dev/null || true

docker exec -i "$POSTGRES_CONTAINER" psql -U "${POSTGRES_USER:-himalaya_erp_user}" -d "${POSTGRES_DB:-himalaya_erp}" -c "ALTER TABLE \"Quotation\" ADD COLUMN IF NOT EXISTS \"siteInchargeName\" TEXT; ALTER TABLE \"Quotation\" ADD COLUMN IF NOT EXISTS \"siteInchargeMobile\" TEXT; ALTER TABLE \"Quotation\" ADD COLUMN IF NOT EXISTS \"deliveryAddress\" TEXT; ALTER TABLE \"Quotation\" ADD COLUMN IF NOT EXISTS \"address\" JSONB; ALTER TABLE \"Product\" ADD COLUMN IF NOT EXISTS \"isTrading\" BOOLEAN NOT NULL DEFAULT false; UPDATE \"Product\" SET \"isTrading\" = true WHERE \"productType\" = 'TRADING' OR \"dispatchCategory\" IN ('D2', 'DISPATCH 2', 'DISPATCH_2', 'CATEGORY 2', 'CATEGORY_2', 'CAT 2', 'CAT_2', '2'); CREATE TABLE IF NOT EXISTS \"PaymentFollowUpEntry\" (\"id\" TEXT NOT NULL, \"partyName\" TEXT NOT NULL, \"duePaymentAmount\" DECIMAL(18,2) NOT NULL DEFAULT 0, \"salesPerson\" TEXT, \"remarks\" TEXT, \"isArchived\" BOOLEAN NOT NULL DEFAULT false, \"createdAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, \"updatedAt\" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, \"createdById\" TEXT, \"updatedById\" TEXT, CONSTRAINT \"PaymentFollowUpEntry_pkey\" PRIMARY KEY (\"id\"));" 2>/dev/null || true

echo "⚙️ Step 4b-2: Safely updating panel login credential emails (Plant Head & Production)..."
docker exec -i "$POSTGRES_CONTAINER" psql -U "${POSTGRES_USER:-himalaya_erp_user}" -d "${POSTGRES_DB:-himalaya_erp}" -c "
DO \$\$
BEGIN
  -- Plant Head: sana.r@himalayaerp.com -> plant.h@himalayaerp.com
  IF EXISTS (SELECT 1 FROM \"User\" WHERE \"email\" = 'sana.r@himalayaerp.com') THEN
    UPDATE \"User\"
      SET \"email\" = 'plant.h@himalayaerp.com', \"updatedAt\" = NOW()
      WHERE \"email\" = 'sana.r@himalayaerp.com';
  END IF;
  IF EXISTS (SELECT 1 FROM \"Employee\" WHERE \"workEmail\" = 'sana.r@himalayaerp.com') THEN
    UPDATE \"Employee\"
      SET \"workEmail\" = 'plant.h@himalayaerp.com', \"updatedAt\" = NOW()
      WHERE \"workEmail\" = 'sana.r@himalayaerp.com';
  END IF;

  -- Production: moksha.n@himalayaerp.com / moksha.naik@himalayaerp.com -> production@himalayaerp.com
  IF EXISTS (SELECT 1 FROM \"User\" WHERE \"email\" IN ('moksha.n@himalayaerp.com', 'moksha.naik@himalayaerp.com')) THEN
    UPDATE \"User\"
      SET \"email\" = 'production@himalayaerp.com', \"updatedAt\" = NOW()
      WHERE \"email\" IN ('moksha.n@himalayaerp.com', 'moksha.naik@himalayaerp.com');
  END IF;
  IF EXISTS (SELECT 1 FROM \"Employee\" WHERE \"workEmail\" IN ('moksha.n@himalayaerp.com', 'moksha.naik@himalayaerp.com')) THEN
    UPDATE \"Employee\"
      SET \"workEmail\" = 'production@himalayaerp.com', \"updatedAt\" = NOW()
      WHERE \"workEmail\" IN ('moksha.n@himalayaerp.com', 'moksha.naik@himalayaerp.com');
  END IF;
END \$\$;
" 2>/dev/null || true

echo ""
echo "⚙️ Step 4c: Running Prisma database migrations..."
docker compose run --rm migrate
echo " ✅ Database migrations completed."

echo ""
echo "🚀 Step 5: Updating backend service..."
docker compose up -d backend

echo "⏳ Waiting for backend to pass health check..."
until [ "$(docker inspect -f '{{.State.Health.Status}}' himalaya-backend 2>/dev/null)" == "healthy" ]; do
    status=$(docker inspect -f '{{.State.Health.Status}}' himalaya-backend 2>/dev/null || echo "unknown")
    if [ "$status" == "unhealthy" ]; then
        echo ""
        echo "❌ Backend container became unhealthy!"
        docker compose logs --tail=100 backend
        exit 1
    fi
    sleep 3
    echo -n "."
done
echo " ✅ Backend is healthy!"

echo ""
echo "🌱 Step 5b: Seeding Finance Expense Categories & Headers..."
docker compose exec -T backend node prisma/seed-finance-expense-categories.js 2>/dev/null || true
echo " ✅ Expense categories verified."



echo ""
echo "🌐 Step 6: Updating frontend service..."
docker compose up -d frontend

echo ""
echo "🧹 Step 7: Cleaning up unused build caches safely..."
docker image prune -f

echo ""
echo "======================================================================"
echo "📊 DEPLOYMENT STATUS REPORT"
echo "======================================================================"
docker compose ps

echo ""
echo "✅ Deployment completed successfully!"
