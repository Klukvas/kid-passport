// Overridable, so that two checkouts can run on one machine.
const port = (name, fallback) => Number(process.env[name] ?? fallback);

export const PORTS = {
  mobile: port('E2E_MOBILE_PORT', 4173),
  site: port('E2E_SITE_PORT', 4174),
  api: port('E2E_API_PORT', 3101),
};
