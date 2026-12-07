// Schéma de la base (généré depuis schema.sql, gardé identique).
export default `-- Schéma v1 (Bobinier) — SQLite (fichier unique), migrable vers Postgres sans changement de modèle.
-- Poids en grammes (REAL), dates en UTC (ISO 8601), prix en centimes + devise.

CREATE TABLE IF NOT EXISTS fabricant (
  id            INTEGER PRIMARY KEY,
  nom           TEXT NOT NULL UNIQUE,
  tare_defaut_g REAL CHECK (tare_defaut_g IS NULL OR tare_defaut_g >= 0),   -- poids de la bobine vide
  commentaire   TEXT,
  cree_le       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS filament (
  id             INTEGER PRIMARY KEY,
  fabricant_id   INTEGER REFERENCES fabricant(id) ON DELETE SET NULL,
  nom            TEXT NOT NULL,
  matiere        TEXT NOT NULL,                       -- PLA, PETG, TPU…
  couleurs       TEXT NOT NULL DEFAULT '["#888888"]', -- JSON : 1 couleur ou plusieurs
  sens_couleurs  TEXT CHECK (sens_couleurs IN ('coaxial','longitudinal')),
  diametre_mm    REAL NOT NULL DEFAULT 1.75,
  densite        REAL NOT NULL DEFAULT 1.24,
  poids_net_g    REAL,                                -- 1000 pour une bobine d'1 kg
  tare_g         REAL,                                -- prime sur la tare du fabricant
  temp_buse      INTEGER,
  temp_plateau   INTEGER,
  prix_centimes  INTEGER,
  devise         TEXT NOT NULL DEFAULT 'EUR',
  ref_catalogue  TEXT,                                -- identifiant dans le catalogue importé
  commentaire    TEXT,
  cree_le        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS filament_fabricant ON filament(fabricant_id);

CREATE TABLE IF NOT EXISTS emplacement (                            -- étagère, boîte sèche, imprimante
  id    INTEGER PRIMARY KEY,
  nom   TEXT NOT NULL UNIQUE,
  ordre INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bobine (
  id                INTEGER PRIMARY KEY,
  filament_id       INTEGER NOT NULL REFERENCES filament(id) ON DELETE RESTRICT,
  emplacement_id    INTEGER REFERENCES emplacement(id) ON DELETE SET NULL,
  poids_initial_g   REAL NOT NULL CHECK (poids_initial_g > 0),
  poids_utilise_g   REAL NOT NULL DEFAULT 0 CHECK (poids_utilise_g >= 0),
  tare_g            REAL,                             -- prime sur filament puis fabricant
  lot               TEXT,
  prix_centimes     INTEGER,
  premiere_utilisation TEXT,
  derniere_utilisation TEXT,
  derniere_pesee    TEXT,
  archivee          INTEGER NOT NULL DEFAULT 0 CHECK (archivee IN (0,1)),
  commentaire       TEXT,
  champs_perso      TEXT NOT NULL DEFAULT '{}',       -- JSON
  cree_le           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS bobine_filament ON bobine(filament_id);
CREATE INDEX IF NOT EXISTS bobine_emplacement ON bobine(emplacement_id, archivee);
CREATE INDEX IF NOT EXISTS bobine_derniere_utilisation ON bobine(derniere_utilisation);

CREATE TABLE IF NOT EXISTS imprimante (
  id          INTEGER PRIMARY KEY,
  nom         TEXT NOT NULL,
  modele      TEXT NOT NULL,                          -- A1, P1S, X1C…
  adresse_ip  TEXT,
  numero_serie TEXT UNIQUE,                           -- le code d'accès reste dans .env, jamais en base
  emplacements_ams INTEGER NOT NULL DEFAULT 4
);

-- Quelle bobine est dans quel emplacement AMS (correctif n°2) : choisi par l'utilisateur, jamais écrasé en silence.
CREATE TABLE IF NOT EXISTS chargement (
  imprimante_id INTEGER NOT NULL REFERENCES imprimante(id) ON DELETE CASCADE,
  slot          TEXT NOT NULL,                        -- 'A1'..'A4', 'EXT'
  bobine_id     INTEGER REFERENCES bobine(id) ON DELETE SET NULL,
  source        TEXT NOT NULL CHECK (source IN ('manuel','rfid')),
  verrouille    INTEGER NOT NULL DEFAULT 1,           -- 1 = l'AMS ne peut pas remplacer ce choix
  mis_a_jour    TEXT NOT NULL,
  PRIMARY KEY (imprimante_id, slot)
);

-- Journal de chaque décompte et de chaque changement d'emplacement (correctif n°3).
CREATE TABLE IF NOT EXISTS evenement (
  id            INTEGER PRIMARY KEY,
  type          TEXT NOT NULL CHECK (type IN ('impression','pesee','ajustement','changement_slot','archivage')),
  bobine_id     INTEGER REFERENCES bobine(id) ON DELETE CASCADE,
  imprimante_id INTEGER REFERENCES imprimante(id) ON DELETE SET NULL,
  slot          TEXT,
  delta_g       REAL,
  statut        TEXT NOT NULL DEFAULT 'applique' CHECK (statut IN ('applique','en_attente','annule')),
  cle_unique    TEXT UNIQUE,                          -- idempotence : tâche + slot, un message reçu deux fois ne décompte qu'une fois
  detail        TEXT,                                 -- JSON
  cree_le       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS evenement_bobine ON evenement(bobine_id, cree_le);

CREATE TABLE IF NOT EXISTS definition_champ (
  entite   TEXT NOT NULL CHECK (entite IN ('bobine','filament','fabricant')),
  cle      TEXT NOT NULL,
  libelle  TEXT NOT NULL,
  type     TEXT NOT NULL CHECK (type IN ('texte','entier','decimal','date','booleen','choix')),
  options  TEXT,                                      -- JSON pour 'choix'
  unite    TEXT,
  PRIMARY KEY (entite, cle)
);

CREATE TABLE IF NOT EXISTS reglage (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
`;
