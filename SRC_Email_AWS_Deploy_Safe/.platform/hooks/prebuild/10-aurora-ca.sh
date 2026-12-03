#!/usr/bin/env bash
set -euo pipefail

install -d -m 0755 /etc/pki/srca
bundle=$(mktemp /etc/pki/srca/aurora.XXXXXXXX)
trap 'rm -f "$bundle"' EXIT
curl --fail --silent --show-error --retry 3 --connect-timeout 15 --max-time 90 \
  https://truststore.pki.rds.amazonaws.com/us-east-2/us-east-2-bundle.pem -o "$bundle"
openssl crl2pkcs7 -nocrl -certfile "$bundle" | openssl pkcs7 -print_certs -noout >/dev/null
chmod 0644 "$bundle"
mv "$bundle" /etc/pki/srca/aurora-us-east-2.pem
