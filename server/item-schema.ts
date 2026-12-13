// Eingaben für „Elemente anlegen“ und „Elemente ändern“ – eine Definition für drei Stellen:
//   • Claudes Werkzeuge im Chat (ai-tools.ts)
//   • die öffentliche API (v1.ts prüft Anfragen damit)
//   • die API-Beschreibung (api-catalog.ts erzeugt daraus /endpoints, OpenAPI und API.md)
// Reine Daten ohne Datenbank, damit auch das Doku-Skript sie laden kann.
//
// Vorsicht beim Ändern: Diese Texte gehören zu Claudes Werkzeugliste. Jede Änderung macht Anthropics
// Zwischenspeicher für laufende Unterhaltungen einmal ungültig.
//
// Die Beschreibungen sind englisch (eine Sprache für alle Agenten); die Prüfmeldungen von checkInput gehen
// an den Aufrufer und kommen über tr() in seiner Sprache (Standard Englisch).
import { tr } from './i18n.ts';

/** Art, Felder und Status aus der Struktur des Teams (get_structure). */
const ROLE_FIELDS = {
  role: { type: 'string', description: 'Structure kind (name/ID, e.g. Module, Decision); "" removes.' },
  props: { type: 'object', additionalProperties: { type: 'string' }, description: 'Kind fields as { "Field": "value" }; "" removes.' },
  state: { type: 'string', description: 'Structure status (e.g. planned, in progress, done); "" removes.' },
};
const RELATION_FIELD = { type: 'string', description: 'Structure relation (name/ID, e.g. calls); "" removes.' };

export const HUES = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'];
export const NEW_TYPES = ['note', 'text', 'checklist', 'frame', 'shape', 'link'] as const;

export const BOARD_ID = { type: 'string', description: 'Board ID (omit for current chat board).' };

export const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + '…' : s);

/** Wie eine Verbindung geführt wird. */
const ROUTE = {
  type: 'string', enum: ['elbow', 'straight'],
  description: 'Line routing: elbow (default) or straight.',
};

/** Platzangabe relativ zu einem anderen Element – statt Koordinaten auszurechnen. */
const beside = (_what: string, anchor: string) => ({
  rightOf: { type: 'string', description: `Place right of ${anchor}.` },
  leftOf: { type: 'string', description: `Place left of ${anchor}.` },
  below: { type: 'string', description: `Place below ${anchor}.` },
  above: { type: 'string', description: `Place above ${anchor}.` },
  gap: { type: 'number', description: 'Gap in px (default 40).' },
  align: { type: 'string', enum: ['start', 'center', 'end'], description: 'Alignment: center (default), start, end.' },
});

export const CREATE_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    items: {
      type: 'array',
      description: 'New items (may be empty if only adding connections).',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...NEW_TYPES] },
          ref: { type: 'string', description: 'Local alias for `connections` or `frame` in this call.' },
          text: { type: 'string', description: 'Content for note, text or shape (plain text, newlines allowed).' },
          title: { type: 'string', description: 'Heading (frame/checklist) or details title.' },
          description: { type: 'string', description: 'Details description (max 5000 chars).' },
          link: { type: 'string', description: 'http/https link in details.' },
          entries: { type: 'array', items: { type: 'string' }, description: 'Checklist items.' },
          shape: { type: 'string', enum: ['rect', 'ellipse', 'diamond'], description: 'Shape (default rect).' },
          url: { type: 'string', description: 'http/https URL for type link.' },
          size: { type: 'number', description: 'Font size for type text (16/24/40/64).' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          frame: { type: 'string', description: 'Target frame ID or local `ref`.' },
          ...beside('the item', 'item ID or local `ref`'),
          ...ROLE_FIELDS,
          x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
        },
        required: ['type'],
        additionalProperties: false,
      },
    },
    connections: {
      type: 'array',
      description: 'Arrows/lines between items (not frames).',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Local `ref` or existing item ID.' },
          to: { type: 'string', description: 'Local `ref` or existing item ID.' },
          label: { type: 'string', description: 'Arrow label (max 60 chars).' },
          arrow: { type: 'boolean', description: 'Arrowhead (default true).' },
          dashed: { type: 'boolean' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          route: ROUTE,
          relation: RELATION_FIELD,
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
    at: {
      type: 'object',
      description: 'Top-left corner for unpositioned items.',
      properties: { x: { type: 'number' }, y: { type: 'number' } },
      required: ['x', 'y'],
      additionalProperties: false,
    },
  },
  required: ['items'],
  additionalProperties: false,
};

export const UPDATE_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    updates: {
      type: 'array',
      description: 'Item changes to apply (at most 100 per call).',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          if_version: { type: 'integer', description: 'Expected item `version`; rejects stale writes without overwriting.' },
          text: { type: 'string', description: 'New content (note/text/shape).' },
          title: { type: 'string', description: 'Heading, caption or details title.' },
          name: { type: 'string', description: 'New ER table name.' },
          fields: {
            type: 'array',
            description: 'Replaces all ER table columns (matching names keep IDs).',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                type: { type: 'string', description: 'SQL type.' },
                pk: { type: 'boolean' },
                fk: { type: 'boolean' },
                not_null: { type: 'boolean' },
                unique: { type: 'boolean' },
                references: { type: 'string', description: 'FK target as table.column.' },
              },
              required: ['name'],
              additionalProperties: false,
            },
          },
          description: { type: 'string' },
          link: { type: 'string', description: 'http/https link; "" removes.' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          entries: {
            type: 'array',
            description: 'Replaces all checklist entries.',
            items: {
              type: 'object',
              properties: { text: { type: 'string' }, done: { type: 'boolean' } },
              required: ['text'],
              additionalProperties: false,
            },
          },
          size: { type: 'number', description: 'Font size (text only).' },
          ...ROLE_FIELDS,
          x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
  required: ['updates'],
  additionalProperties: false,
};

export const MOVE_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    moves: {
      type: 'array',
      description: 'Moves in order. Each needs `id` or `ids` and one target: x/y, dx/dy, rightOf/leftOf/above/below or `into`.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          ids: { type: 'array', items: { type: 'string' }, description: 'Move multiple items together keeping relative offsets.' },
          x: { type: 'number' },
          y: { type: 'number' },
          dx: { type: 'number', description: 'Delta x in px.' },
          dy: { type: 'number', description: 'Delta y in px.' },
          ...beside('the items', 'existing item ID'),
          into: { type: 'string', description: 'Target frame ID (grows automatically).' },
        },
        additionalProperties: false,
      },
    },
  },
  required: ['moves'],
  additionalProperties: false,
};

export const DIAGRAM_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    title: { type: 'string', description: 'Heading (frame around diagram if no groups, else title above).' },
    direction: { type: 'string', enum: ['right', 'down'], description: 'Flow: right (default) or down.' },
    route: ROUTE,
    nodes: {
      type: 'array',
      description: 'Diagram nodes with local `id` and `text`.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Local node alias for `edges`.' },
          text: { type: 'string', description: 'Node label.' },
          shape: { type: 'string', enum: ['rect', 'ellipse', 'diamond', 'note'], description: 'rect (default), ellipse, diamond or note.' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          group: { type: 'string', description: 'Group `id` from `groups`.' },
          title: { type: 'string' },
          description: { type: 'string' },
          link: { type: 'string' },
          ...ROLE_FIELDS,
        },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
    edges: {
      type: 'array',
      description: 'Connections between node `id`s or existing item IDs.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          label: { type: 'string' },
          relation: RELATION_FIELD,
          arrow: { type: 'boolean' },
          dashed: { type: 'boolean' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
    groups: {
      type: 'array',
      description: 'Frames grouping nodes (e.g. layers or phases).',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          color: { type: 'string', enum: HUES },
        },
        required: ['id', 'title'],
        additionalProperties: false,
      },
    },
    at: {
      type: 'object',
      description: 'Top-left corner coordinates for placing the diagram.',
      properties: { x: { type: 'number' }, y: { type: 'number' } },
      required: ['x', 'y'],
      additionalProperties: false,
    },
    rightOf: { type: 'string', description: 'Place diagram right of item ID.' },
    below: { type: 'string', description: 'Place diagram below item ID.' },
  },
  required: ['nodes'],
  additionalProperties: false,
};

export const ARRANGE_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    ids: { type: 'array', items: { type: 'string' }, description: 'Item or frame IDs to arrange in order (at least 2).' },
    mode: { type: 'string', enum: ['grid', 'row', 'column'], description: 'Layout mode: grid, row or column.' },
    columns: { type: 'integer', description: 'Grid columns.' },
    gap: { type: 'number', description: 'Gap in px (default 24).' },
    x: { type: 'number', description: 'Optional start X coordinate in px.' }, y: { type: 'number', description: 'Optional start Y coordinate in px.' },
  },
  required: ['ids', 'mode'],
  additionalProperties: false,
};

export const TIDY_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    ids: { type: 'array', items: { type: 'string' }, description: 'Subset to tidy (omit for whole board).' },
    direction: { type: 'string', enum: ['auto', 'right', 'down'], description: 'auto (default), right or down.' },
    route: { type: 'string', enum: ['elbow', 'straight', 'keep'], description: 'elbow (default), straight or keep.' },
    colors: { type: 'boolean', description: 'Color arrows to distinguish crossings (default false).' },
  },
  additionalProperties: false,
};

const CARDINALITY = { type: 'string', enum: ['1:1', '1:n', 'n:1', 'n:m'] };
const NOTATION = { type: 'string', enum: ['crow', 'chen', 'minmax'], description: 'crow (default), chen or minmax.' };

export const ER_MODEL_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    title: { type: 'string', description: 'Frame title around the model.' },
    sql: { type: 'string', description: 'CREATE TABLE SQL (alternative to tables/relations).' },
    tables: {
      type: 'array',
      description: 'Tables with columns (alternative to `sql`).',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          color: { type: 'string', enum: [...HUES] },
          description: { type: 'string' },
          columns: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                type: { type: 'string', description: 'SQL type (default TEXT).' },
                pk: { type: 'boolean' },
                not_null: { type: 'boolean' },
                unique: { type: 'boolean' },
                references: { type: 'string', description: 'FK target as table.column (auto-creates relation).' },
              },
              required: ['name'],
              additionalProperties: false,
            },
          },
        },
        required: ['name', 'columns'],
        additionalProperties: false,
      },
    },
    relations: {
      type: 'array',
      description: 'Extra relationships beyond `references`.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          from_column: { type: 'string' },
          to_column: { type: 'string' },
          cardinality: CARDINALITY,
          optional: { type: 'boolean' },
          label: { type: 'string' },
        },
        required: ['from', 'to', 'cardinality'],
        additionalProperties: false,
      },
    },
    notation: NOTATION,
    direction: { type: 'string', enum: ['right', 'down'], description: 'Layout flow: right (default) or down.' },
    at: { type: 'object', description: 'Top-left corner coordinates for placing the ER model.', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'], additionalProperties: false },
    rightOf: { type: 'string', description: 'Place ER model right of item ID.' },
    below: { type: 'string', description: 'Place ER model below item ID.' },
  },
  additionalProperties: false,
};

const DAY = { type: 'string', description: 'YYYY-MM-DD.' };

export const TIMELINE_INPUT = {
  type: 'object',
  properties: {
    from: { ...DAY, description: 'Start date inclusive (YYYY-MM-DD).' },
    to: { ...DAY, description: 'End date inclusive (YYYY-MM-DD).' },
  },
  additionalProperties: false,
};

export const SAVE_EVENTS_INPUT = {
  type: 'object',
  properties: {
    events: {
      type: 'array',
      description: 'Create (no id) or update (with id); max 50.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Existing event ID (omit to create).' },
          title: { type: 'string', description: 'Title (max 120 chars).' },
          date: { ...DAY, description: 'Start date YYYY-MM-DD (required on create).' },
          end_date: { type: 'string', description: 'End date YYYY-MM-DD; "" removes.' },
          kind: { type: 'string', enum: ['milestone', 'event'] },
          color: { type: 'string', enum: ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'] },
          description: { type: 'string', description: 'Max 2000 chars.' },
        },
        additionalProperties: false,
      },
    },
  },
  required: ['events'],
  additionalProperties: false,
};

export const GROUP_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    ids: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Item IDs to wrap in a frame.' },
    title: { type: 'string', description: 'Heading of the new frame.' },
    color: { type: 'string', enum: ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'], description: 'Color of the new frame.' },
  },
  required: ['ids'],
  additionalProperties: false,
};

/** Nur über die API: Verbindungen umhängen und beschriften. */
export const UPDATE_CONNECTIONS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    updates: {
      type: 'array',
      description: 'Only fields that change.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Connection ID (from GET …/connections).' },
          if_version: { type: 'integer', description: 'Expected `version`; rejects stale writes.' },
          from: { type: 'string' },
          to: { type: 'string' },
          label: { type: 'string', description: '"" removes.' },
          arrow: { type: 'boolean' },
          dashed: { type: 'boolean' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          route: ROUTE,
          relation: RELATION_FIELD,
          bends: {
            type: 'array',
            maxItems: 20,
            description: 'Custom waypoints in board coords; [] restores auto-routing.',
            items: {
              type: 'object',
              properties: { x: { type: 'number' }, y: { type: 'number' } },
              required: ['x', 'y'],
              additionalProperties: false,
            },
          },
          cardinality: { ...CARDINALITY, enum: [...CARDINALITY.enum, ''], description: 'ER cardinality; "" reverts to arrow.' },
          notation: NOTATION,
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
  required: ['updates'],
  additionalProperties: false,
};

/** Nur über die API, und nur mit einem Schlüssel, der löschen darf. */
export const DELETE_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    ids: { type: 'array', items: { type: 'string' }, description: 'Item IDs to move to trash.' },
    keepConnections: { type: 'boolean', description: 'Keep attached arrows (default false).' },
  },
  required: ['ids'],
  additionalProperties: false,
};

/** Eine Datei von einer Web-Adresse holen und aufs Board legen – über die API und MCP, nicht im Chat. */
export const UPLOAD_URL_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    url: { type: 'string', description: 'Public direct http/https file URL.' },
    name: { type: 'string', description: 'Override filename.' },
    title: { type: 'string', description: 'Title/caption (max 200 chars).' },
    description: { type: 'string', description: 'Details description (max 4000 chars).' },
    link: { type: 'string', description: 'Optional http/https reference link in details.' },
    ...beside('the item', 'existing item ID'),
    frame: { type: 'string', description: 'Target frame ID.' },
    x: { type: 'number', description: 'Optional X coordinate in px.' },
    y: { type: 'number', description: 'Optional Y coordinate in px.' },
  },
  required: ['url'],
  additionalProperties: false,
};

/** Prüft eine Werkzeug-Eingabe gegen ihr Schema. Gibt die erste Abweichung als Satz zurück oder null. */
export function checkInput(schema: any, value: unknown, at = 'input', lang = 'en'): string | null {
  switch (schema.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return tr(lang, 'api:check.object', { at });
      const obj = value as Record<string, unknown>;
      for (const key of schema.required ?? []) if (obj[key] === undefined || obj[key] === null) return tr(lang, 'api:check.missing', { at: `${at}.${key}` });
      for (const [key, v] of Object.entries(obj)) {
        // Freie Schlüssel (z. B. Felder einer Art: { "Feldname": "Wert" }) prüft additionalProperties
        const sub = schema.properties?.[key] ?? (schema.additionalProperties && typeof schema.additionalProperties === 'object' ? schema.additionalProperties : undefined);
        if (!sub) {
          const allowed = Object.keys(schema.properties ?? {});
          return allowed.length
            ? tr(lang, 'api:check.unknownField', { at: `${at}.${key}`, allowed: allowed.join(', ') })
            : tr(lang, 'api:check.noFields', { at: `${at}.${key}` });
        }
        if (v === null) {
          delete obj[key];
          continue;
        }
        const err = checkInput(sub, v, `${at}.${key}`, lang);
        if (err) return err;
      }
      return null;
    }
    case 'array': {
      if (!Array.isArray(value)) return tr(lang, 'api:check.array', { at });
      for (const [i, v] of value.entries()) {
        const err = checkInput(schema.items, v, `${at}[${i}]`, lang);
        if (err) return err;
      }
      return null;
    }
    case 'string':
      if (typeof value !== 'string') return tr(lang, 'api:check.string', { at });
      // Ein leerer Wert in der Liste (z. B. role "" = entfernen bei update_repo) steht als "" da statt als leere Stelle am Ende
      if (schema.enum && !schema.enum.includes(value)) return tr(lang, 'api:check.notAllowed', { at, value: clip(value, 40), allowed: schema.enum.map((v: unknown) => (v === '' ? '""' : String(v))).join(', ') });
      return null;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : tr(lang, 'api:check.number', { at });
    case 'integer':
      return Number.isInteger(value) ? null : tr(lang, 'api:check.integer', { at });
    case 'boolean':
      return typeof value === 'boolean' ? null : tr(lang, 'api:check.boolean', { at });
    default:
      return null;
  }
}
