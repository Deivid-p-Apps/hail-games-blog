#!/usr/bin/env bash
# Testes locais reais do painel PHP (requer php, curl não é usado; python3 sim).
set -euo pipefail
cd "$(dirname "$0")/../.."
exec python3 admin-php/tests/run.py
