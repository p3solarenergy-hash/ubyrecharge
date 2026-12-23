const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '../docs/nova/app/core/dados.js'), 'utf8');
assert(/\[\/\^#\\\/seguros\(\\\/\|\$\)\/, SEGUROS_SCOPE\]/.test(src), 'rota #/seguros grava com o escopo seguros');
assert(/seguros: SEGUROS_SCOPE/.test(src), 'escopo nomeado para comGravacao');
assert(/uby_seguros: \["insert", "update"\]/.test(src) && !/uby_seguros: \[[^\]]*delete/.test(src), 'sem apagar');
for (const fn of ['listSeguros', 'salvarSeguro', 'renovarSeguro', 'encerrarSeguro', 'enviarDocumentoSeguro', 'linkDocumentoSeguro'])
  assert(new RegExp(`\\b${fn},`).test(src.slice(src.indexOf('window.UBY_SUPABASE = {'))), `${fn} exportada`);
assert(/<script src="app\/core\/dados\.js\?v=7"><\/script>/.test(fs.readFileSync(path.join(__dirname, '../docs/nova/index.html'), 'utf8')));
console.log('seguros_dados: ok');
