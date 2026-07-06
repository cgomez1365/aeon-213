#!/bin/bash
if ! command -v node &> /dev/null; then
  echo ""
  echo "  [ERROR] Node.js is not installed."
  echo "  Download it at: https://nodejs.org"
  echo ""
  exit 1
fi
node "$(dirname "$0")/launch.js"
