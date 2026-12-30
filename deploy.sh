#!/bin/sh
# Deployments are performed only by the approved GitHub Actions workflows.
# This legacy script targeted a different server; fail closed to prevent use.
printf '%s\n' 'ERRO: deploy.sh desativado. Use o workflow GitHub Actions aprovado para o host configurado.' >&2
exit 1
