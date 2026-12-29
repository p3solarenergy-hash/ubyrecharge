const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '../docs/nova/app/core/dados.js'), 'utf8');
assert(/\[\/\^#\\\/seguros\(\\\/\|\$\)\/, SEGUROS_SCOPE\]/.test(src), 'rota #/seguros grava com o escopo seguros');
assert(/seguros: SEGUROS_SCOPE/.test(src), 'escopo nomeado para comGravacao');
assert(/uby_seguros: \["insert", "update"\]/.test(src) && !/uby_seguros: \[[^\]]*delete/.test(src), 'sem apagar');
for (const fn of ['listSeguros', 'salvarSeguro', 'renovarSeguro', 'encerrarSeguro', 'enviarDocumentoSeguro', 'linkDocumentoSeguro'])
  assert(new RegExp(`\\b${fn},`).test(src.slice(src.indexOf('window.UBY_SUPABASE = {'))), `${fn} exportada`);
// A versao so cresce: precisa ser a 7 (que trouxe os seguros) ou mais nova.
const versao = /<script src="app\/core\/dados\.js\?v=(\d+)"><\/script>/.exec(fs.readFileSync(path.join(__dirname, '../docs/nova/index.html'), 'utf8'));
assert(versao && Number(versao[1]) >= 7, 'dados.js v7 ou mais nova no index');
console.log('seguros_dados: ok');
