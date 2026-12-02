// -----------------------------------------------------------------------------
// Every text the user reads (status, buttons, scene errors), in English and
// French. Never the API key, the URL of a request nor the text of a push.
// -----------------------------------------------------------------------------

const join = (...parts) => ({
  en: parts.map((p) => p.en).join(' '),
  fr: parts.map((p) => p.fr).join(' '),
});

const BLOCKERS = {
  key_missing: {
    en: 'Paste your Join API key in the configuration.',
    fr: "Collez votre clé d'API Join dans la configuration.",
  },
  key_invalid: {
    en: 'The Join API key cannot be read: copy it again from the Join website (letters and digits only).',
    fr: "La clé d'API Join est illisible : copiez-la de nouveau depuis le site de Join (lettres et chiffres seulement).",
  },
  devices_missing: {
    en: 'Type the recipients in the configuration: device ids, or one group such as group.android.',
    fr: 'Saisissez les destinataires dans la configuration : identifiants d’appareils, ou un groupe comme group.android.',
  },
  devices_invalid: {
    en: 'A recipient cannot be read: type device ids (button "List my Join devices") or one group of the list.',
    fr: 'Un destinataire est illisible : saisissez des identifiants d’appareils (bouton « Lister mes appareils Join ») ou un groupe de la liste.',
  },
  devices_too_many: {
    en: 'At most 10 recipients.',
    fr: 'Dix destinataires au plus.',
  },
  devices_group_alone: {
    en: 'A group (group.all, group.android...) is used alone, without other recipients.',
    fr: "Un groupe (group.all, group.android...) s'utilise seul, sans autre destinataire.",
  },
};

/** Why a push was not sent (nothing left), or why it was sent without confirmation. */
const REASONS = {
  closed: { en: 'the integration is stopping', fr: "l'intégration s'arrête" },
  config_unread: {
    en: 'the configuration is not read yet',
    fr: "la configuration n'est pas encore lue",
  },
  config_changed: { en: 'the configuration changed', fr: 'la configuration a changé' },
  empty: { en: 'the text is empty', fr: 'le texte est vide' },
  too_long: {
    en: 'the request would be too long',
    fr: 'la requête serait trop longue',
  },
  queue_full: { en: 'too many pushes are waiting', fr: "trop d'envois sont en attente" },
  deadline: {
    en: 'the push waited too long in the queue',
    fr: "l'envoi a trop attendu dans la file",
  },
  device_unknown: {
    en: 'this device is not one of the recipients of the configuration',
    fr: 'cet appareil ne fait pas partie des destinataires de la configuration',
  },
  no_commands: {
    en: 'no Tasker command is allowed in the configuration',
    fr: "aucune commande Tasker n'est autorisée dans la configuration",
  },
  commands_invalid: {
    en: 'the list of allowed commands cannot be read',
    fr: 'la liste des commandes autorisées est illisible',
  },
  command_empty: { en: 'the command is empty', fr: 'la commande est vide' },
  command_too_long: {
    en: 'the command is longer than 500 characters',
    fr: 'la commande dépasse 500 caractères',
  },
  command_invalid: {
    en: 'the command holds a control character',
    fr: 'la commande contient un caractère de contrôle',
  },
  command_not_allowed: {
    en: 'this command is not in the list of allowed commands',
    fr: "cette commande n'est pas dans la liste des commandes autorisées",
  },
  key_refused: {
    en: 'Join refused the API key (type a new one, or click "Send a test notification" to try it again)',
    fr: "Join a refusé la clé d'API (saisissez-en une nouvelle, ou cliquez sur « Envoyer une notification de test » pour la réessayer)",
  },
  certificate: {
    en: 'the certificate of the Join API was refused',
    fr: "le certificat de l'API Join a été refusé",
  },
  bad_answer: { en: 'Join did not answer in HTTPS', fr: "Join n'a pas répondu en HTTPS" },
  unreachable: { en: 'Join cannot be reached', fr: 'Join est injoignable' },
  timeout: { en: 'Join did not answer in time', fr: "Join n'a pas répondu à temps" },
  too_large: { en: 'the answer of Join is too large', fr: 'la réponse de Join est trop grande' },
  unconfirmed: {
    en: 'the answer of Join cannot be read',
    fr: 'la réponse de Join est illisible',
  },
};

export const T = {
  blocker: (code) => BLOCKERS[code] ?? BLOCKERS.key_invalid,
  configUnread: {
    en: 'The configuration could not be read from Gladys yet: retrying.',
    fr: "La configuration n'a pas encore pu être lue depuis Gladys : nouvel essai.",
  },
  ready: (devices, commands) => ({
    en: `Ready to send to Join (${devices} recipient${devices > 1 ? 's' : ''}, ${
      commands === null
        ? 'allowed commands unreadable'
        : `${commands} Tasker command${commands > 1 ? 's' : ''} allowed`
    }).`,
    fr: `Prêt à envoyer vers Join (${devices} destinataire${devices > 1 ? 's' : ''}, ${
      commands === null
        ? 'commandes autorisées illisibles'
        : `${commands} commande${commands > 1 ? 's' : ''} Tasker autorisée${commands > 1 ? 's' : ''}`
    }).`,
  }),
  keyRefused: {
    en: 'Join refused the API key: nothing is sent until a new key is saved or the test button succeeds.',
    fr: "Join a refusé la clé d'API : rien n'est envoyé avant l'enregistrement d'une nouvelle clé ou la réussite du bouton de test.",
  },
  paused: (minutes) => ({
    en: `Join asked to slow down (HTTP 429 or 5xx): nothing sent for ${minutes} min.`,
    fr: `Join a demandé de ralentir (HTTP 429 ou 5xx) : rien envoyé pendant ${minutes} min.`,
  }),
  /** The outcome of one failed request. */
  failure: (f) => {
    if (f.kind === 'blocked') {
      return join({ en: 'Nothing sent:', fr: 'Rien envoyé :' }, T.blocker(f.reason));
    }
    if (f.kind === 'paused') {
      return {
        en: `Nothing sent: Join asked to slow down, sending resumes in ${f.minutes} min.`,
        fr: `Rien envoyé : Join a demandé de ralentir, l'envoi reprend dans ${f.minutes} min.`,
      };
    }
    if (f.kind === 'pause_started') {
      return {
        en: `Join answered HTTP ${f.status}: push not confirmed, sending paused for ${f.minutes} min.`,
        fr: `Join a répondu HTTP ${f.status} : envoi non confirmé, envois suspendus pendant ${f.minutes} min.`,
      };
    }
    if (f.kind === 'key_refused') {
      return {
        en: `Not sent by Join: ${REASONS.key_refused.en}.`,
        fr: `Non transmis par Join : ${REASONS.key_refused.fr}.`,
      };
    }
    if (f.kind === 'refused') {
      const said = f.message ? ` ("${f.message}")` : '';
      return {
        en: `Join refused the push${said}: check the recipients.`,
        fr: `Join a refusé l'envoi${said} : vérifiez les destinataires.`,
      };
    }
    if (f.kind === 'redirect') {
      return {
        en: `Nothing delivered: Join answered a redirection (HTTP ${f.status}), never followed.`,
        fr: `Rien remis : Join a répondu une redirection (HTTP ${f.status}), jamais suivie.`,
      };
    }
    if (f.kind === 'http') {
      return {
        en: `Join answered HTTP ${f.status}: push not delivered.`,
        fr: `Join a répondu HTTP ${f.status} : envoi non remis.`,
      };
    }
    const reason = REASONS[f.reason] ?? REASONS.unreachable;
    if (f.kind === 'unconfirmed') {
      return {
        en: `Push sent, without confirmation: ${reason.en}. Check the device before sending it again.`,
        fr: `Envoi parti, sans confirmation : ${reason.fr}. Vérifiez l'appareil avant de le renvoyer.`,
      };
    }
    return { en: `Nothing sent: ${reason.en}.`, fr: `Rien envoyé : ${reason.fr}.` };
  },
  testSent: {
    en: 'Test notification accepted by Join (the API does not confirm the display on the device).',
    fr: "Notification de test acceptée par Join (l'API ne confirme pas l'affichage sur l'appareil).",
  },
  testTitle: 'Gladys',
  testText: 'Test notification / notification de test',
  listed: ({ devices, more }) => {
    if (devices.length === 0) {
      return {
        en: 'Join lists no device for this key.',
        fr: "Join n'indique aucun appareil pour cette clé.",
      };
    }
    const lines = devices.map((d) => `${d.name}: ${d.id}`).join(' | ');
    return {
      en: `Your Join devices (name: id): ${lines}${more ? ' | ...' : ''}`,
      fr: `Vos appareils Join (nom : identifiant) : ${lines}${more ? ' | ...' : ''}`,
    };
  },
  join,
};
