'use strict';

/** Tenant da apresentação. Não mistura com o tenant operacional. */
const TENANT_DEMO = 'demo';

const ROTULOS = [
  /^cliente\s+\d+$/i,
  /^embarcador\s+\d+$/i,
  /^destinat[aá]rio\s+\d+$/i,
  /^transportadora\s+\d+$/i,
  /^produto teste\s+\d+$/i,
  /^sku\s*\d+$/i,
  /^nf\s*0*\d+$/i,
  /^0+\d+$/,
  /^carga demo\s+\d+$/i,
  /^demo-\d+$/i,
  /^cidade teste$/i,
  /^demonstra[cç][aã]o$/i,
  /^sem dados - cadastre um cliente$/i,
  /^un$/i,
];

function ehTenantDemo(tenantId) {
  return String(tenantId || '').trim().toLowerCase() === TENANT_DEMO;
}

/**
 * No tenant de demonstração, nome que não é rótulo genérico vira o texto vazio.
 * Fora desse tenant o valor segue como está.
 */
function nomeDemoSeguro(tenantId, nome) {
  if (!ehTenantDemo(tenantId)) return nome;
  const s = nome == null ? '' : String(nome).trim();
  if (!s) return nome;
  if (ROTULOS.some((re) => re.test(s))) return s;
  return 'Sem dados - Cadastre um cliente';
}

function mascararCamposDemo(tenantId, row, campos) {
  if (!ehTenantDemo(tenantId) || !row || typeof row !== 'object') return row;
  const out = Object.assign({}, row);
  for (const campo of campos) {
    if (!Object.prototype.hasOwnProperty.call(out, campo)) continue;
    out[campo] = nomeDemoSeguro(tenantId, out[campo]);
  }
  return out;
}

module.exports = {
  TENANT_DEMO,
  ehTenantDemo,
  nomeDemoSeguro,
  mascararCamposDemo,
};
