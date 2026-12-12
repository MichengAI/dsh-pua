import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const profile = process.env.PUA_TEST_PROFILE;
const installedRequire = profile
  ? createRequire(createRequire(join(profile, 'package.json')).resolve('@michengai/dsh-pua'))
  : undefined;
const defaultLoad = specifier =>
  import(installedRequire ? pathToFileURL(installedRequire.resolve(specifier)).href : specifier);

async function loadOptional(load, specifier) {
  try {
    return await load(specifier);
  } catch {
    return undefined;
  }
}

export async function createSessionCompat(load = defaultLoad) {
  const [cordisMod, sessionMod, storeMod, dataMod, persistedMod] = await Promise.all([
    load('@deepseek-ai/cordis'),
    load('@deepseek-ai/dsh-session'),
    loadOptional(load, '@deepseek-ai/dsh-session-store'),
    loadOptional(load, '@deepseek-ai/dsh-session-data'),
    loadOptional(load, '@deepseek-ai/dsh-session-data-persisted'),
  ]);
  const SessionStore = storeMod?.SessionStore ?? sessionMod.SessionStore;
  const Session = storeMod?.Session ?? sessionMod.Session;
  const ArraySessionData = dataMod?.ArraySessionData;
  const SessionDataService = dataMod?.SessionDataService;
  const PersistedSessionDataService = persistedMod?.PersistedSessionDataService ?? persistedMod?.default;
  const { SESSION_FORMAT_VERSION, checkSessionLog } = sessionMod;
  let fallbackSessionData;

  function defaultSessionDataService() {
    if (!fallbackSessionData && SessionDataService) {
      fallbackSessionData = new SessionDataService(new cordisMod.Context());
    }
    return fallbackSessionData;
  }

  function installSessionData(ctx) {
    if (ctx.get('sessionData')) return;
    if (PersistedSessionDataService) new PersistedSessionDataService(ctx);
    else if (SessionDataService) new SessionDataService(ctx);
  }

  function createSession(id, seed = [], header, inheritedEventCount, service = defaultSessionDataService()) {
    if (typeof Session?.create === 'function') {
      return Session.create(id, seed, header, inheritedEventCount);
    }
    const log = checkSessionLog(id, header, seed, inheritedEventCount, 'snapshot');
    return Session.fromData(new ArraySessionData(log, service), { mode: 'create' });
  }

  return { SessionStore, Session, SESSION_FORMAT_VERSION, installSessionData, createSession };
}

export const { SessionStore, Session, SESSION_FORMAT_VERSION, installSessionData, createSession } =
  await createSessionCompat();
