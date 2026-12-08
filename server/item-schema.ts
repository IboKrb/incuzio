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
  role: { type: 'string', description: 'Item type from the team\'s structure, by name or ID (e.g. “Module”, “Interface”, “Decision”) – get_structure lists them all. An empty text removes the type.' },
  props: { type: 'object', additionalProperties: { type: 'string' }, description: 'Fields of the item type as { "Field name": "value" }, e.g. { "Code path": "server/ws.ts" }. Required fields must be set, choice fields only accept their options; an empty text removes a field.' },
  state: { type: 'string', description: 'Status from the structure (e.g. “planned”, “in progress”, “done”, “outdated”). An empty text removes it.' },
};
const RELATION_FIELD = { type: 'string', description: 'Connection type from the team\'s structure, by name or ID (e.g. “calls”, “reads / writes”). Without its own label, the arrow shows the type\'s name. An empty text removes it.' };

export const HUES = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'];
export const NEW_TYPES = ['note', 'text', 'checklist', 'frame', 'shape', 'link'] as const;

export const BOARD_ID = { type: 'string', description: 'ID of another board. Omit it to use the board the chat is running in.' };

export const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + '…' : s);

/** Wie eine Verbindung geführt wird. */
const ROUTE = {
  type: 'string', enum: ['elbow', 'straight'],
  description: 'How the line is routed: elbow = right angles with bends, around other items (default); straight = straight from edge to edge.',
};

/** Platzangabe relativ zu einem anderen Element – statt Koordinaten auszurechnen. */
const beside = (what: string, anchor: string) => ({
  rightOf: { type: 'string', description: `Places ${what} to the right of this item (${anchor}). The server keeps a gap; if the spot is taken, it moves further down – several “right of A” form a column.` },
  leftOf: { type: 'string', description: `Like rightOf, but to the left (${anchor}).` },
  below: { type: 'string', description: `Places ${what} below this item (${anchor}). If the spot is taken, the server moves further right – several “below A” form a row.` },
  above: { type: 'string', description: `Like below, but above (${anchor}).` },
  gap: { type: 'number', description: 'Gap to the reference item for rightOf, leftOf, above, below (default 40).' },
  align: { type: 'string', enum: ['start', 'center', 'end'], description: 'Alignment with the reference item: center (default), start = top or left edges flush, end = bottom or right edges flush.' },
});

export const CREATE_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    items: {
      type: 'array',
      description: 'The new items. May be empty if you only want to connect existing items.',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...NEW_TYPES] },
          ref: { type: 'string', description: 'A short name of your choice, to connect the item within the same call (`connections`) or to name it as a frame (`frame`).' },
          text: { type: 'string', description: 'Content of note, text and shape. Line breaks are allowed; Markdown is not rendered.' },
          title: { type: 'string', description: 'Title: the heading for frame and checklist; for all others the title in the item\'s details (right sidebar).' },
          description: { type: 'string', description: 'Description in the item\'s details (right sidebar) – for explanations, background, decisions; at most 5000 characters.' },
          link: { type: 'string', description: 'Link stored on the item (http/https), e.g. to docs, a ticket or a source.' },
          entries: { type: 'array', items: { type: 'string' }, description: 'Entries of a checklist.' },
          shape: { type: 'string', enum: ['rect', 'ellipse', 'diamond'], description: 'Shape for type shape (default rect).' },
          url: { type: 'string', description: 'URL for type link (http or https).' },
          size: { type: 'number', description: 'Font size for type text: 16 small, 24 normal, 40 heading, 64 very large.' },
          color: { type: 'string', enum: [...HUES, 'auto'], description: 'Color. Notes and frames: a hue (default yellow or blue). Text and shapes: auto or a hue.' },
          frame: { type: 'string', description: 'ID of an existing frame, or the `ref` of a frame from this call, to put the item into.' },
          ...beside('the item', 'ID of an existing item or a `ref` from this call'),
          ...ROLE_FIELDS,
          x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
        },
        required: ['type'],
        additionalProperties: false,
      },
    },
    connections: {
      type: 'array',
      description: 'Arrows or lines between items. They snap on and follow when someone moves the items. Frames cannot be connected.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', description: '`ref` from this call or the ID of an existing item.' },
          to: { type: 'string', description: '`ref` from this call or the ID of an existing item.' },
          label: { type: 'string', description: 'Label on the line, e.g. “yes”, “no”, “HTTPS” (at most 60 characters).' },
          arrow: { type: 'boolean', description: 'Arrowhead at the target (default true).' },
          dashed: { type: 'boolean', description: 'Dashed, e.g. for optional or asynchronous paths.' },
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
      description: 'Top-left corner for everything that has neither its own position nor a frame.',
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
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          if_version: { type: 'integer', description: 'The version you read (`version` when reading the item). If someone has changed the item since, nothing is saved and you get the new version – read again, then decide. Strongly recommended when you change other people\'s content.' },
          text: { type: 'string', description: 'New content (note, text, shape only).' },
          title: { type: 'string', description: 'Title: the heading for frames and checklists, the caption for images and videos, otherwise the title in the details.' },
          name: { type: 'string', description: 'New name of a table (ER model).' },
          fields: {
            type: 'array',
            description: 'Replaces all columns of a table (ER model). Existing columns with the same name keep their ID, so attached relationships stay in place.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'Column name.' },
                type: { type: 'string', description: 'SQL data type, e.g. INT, VARCHAR(100).' },
                pk: { type: 'boolean', description: 'Primary key.' },
                fk: { type: 'boolean', description: 'Foreign key.' },
                not_null: { type: 'boolean', description: 'NOT NULL.' },
                unique: { type: 'boolean', description: 'UNIQUE.' },
                references: { type: 'string', description: 'Target of the foreign key as “table.column”.' },
              },
              required: ['name'],
              additionalProperties: false,
            },
          },
          description: { type: 'string', description: 'Description in the item\'s details.' },
          link: { type: 'string', description: 'Link stored on the item (http/https); an empty text removes it.' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          entries: {
            type: 'array',
            description: 'Replaces all entries of a checklist.',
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
      description: 'The moves, carried out in order. Each needs `id` or `ids` and exactly one target: x/y, dx/dy, a side (rightOf, leftOf, above, below) or `into`.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'The item to move.' },
          ids: { type: 'array', items: { type: 'string' }, description: 'Several items at once: they move as a group and keep their positions relative to each other.' },
          x: { type: 'number', description: 'New left edge (for a group: that of the whole group).' },
          y: { type: 'number', description: 'New top edge.' },
          dx: { type: 'number', description: 'Move this many pixels to the right (negative: to the left).' },
          dy: { type: 'number', description: 'Move this many pixels down (negative: up).' },
          ...beside('the items', 'ID of an item on the board'),
          into: { type: 'string', description: 'ID of a frame: the items move to the next free spot in this frame; the frame grows if needed.' },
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
    title: { type: 'string', description: 'Heading. Without groups it becomes a frame around the whole diagram, with groups a heading above it.' },
    direction: { type: 'string', enum: ['right', 'down'], description: 'Flow direction: right = left to right (default), down = top to bottom.' },
    route: { ...ROUTE, description: 'Routing of all arrows in the diagram: elbow = right angles with bends (default), straight = straight.' },
    nodes: {
      type: 'array',
      description: 'The nodes. On a tie, the order decides what goes further up or left.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'A short name of your choice that `edges` refer to, e.g. “login”.' },
          text: { type: 'string', description: 'Label of the node.' },
          shape: { type: 'string', enum: ['rect', 'ellipse', 'diamond', 'note'], description: 'rect = step or component (default), ellipse = start/end, diamond = decision, note = sticky note.' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          group: { type: 'string', description: '`id` of a group from `groups` whose frame the node sits in.' },
          title: { type: 'string', description: 'Title in the node\'s details (right sidebar).' },
          description: { type: 'string', description: 'Description in the node\'s details – what the step or component does.' },
          link: { type: 'string', description: 'Link in the details (http/https).' },
          ...ROLE_FIELDS,
        },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
    edges: {
      type: 'array',
      description: 'The connections between the nodes. `from` and `to` are node `id`s from this call or IDs of existing items on the board.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          label: { type: 'string', description: 'Label on the arrow, e.g. “yes”, “no”, “REST”.' },
          relation: RELATION_FIELD,
          arrow: { type: 'boolean', description: 'Arrowhead at the target (default true).' },
          dashed: { type: 'boolean', description: 'Dashed, e.g. for optional or asynchronous paths.' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
    groups: {
      type: 'array',
      description: 'Labeled frames that group nodes – e.g. client, server, database in an architecture, or the phases of a flow.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Short name the nodes refer to in `group`.' },
          title: { type: 'string', description: 'Title of the frame.' },
          color: { type: 'string', enum: HUES },
        },
        required: ['id', 'title'],
        additionalProperties: false,
      },
    },
    at: {
      type: 'object',
      description: 'Top-left corner of the diagram. Without it, the diagram lands in the free space below the existing content.',
      properties: { x: { type: 'number' }, y: { type: 'number' } },
      required: ['x', 'y'],
      additionalProperties: false,
    },
    rightOf: { type: 'string', description: 'Instead of `at`: place the whole diagram to the right of this existing item (ID).' },
    below: { type: 'string', description: 'Instead of `at`: place the whole diagram below this existing item (ID).' },
  },
  required: ['nodes'],
  additionalProperties: false,
};

export const ARRANGE_ITEMS_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    ids: { type: 'array', items: { type: 'string' }, description: 'The items in the order you want.' },
    mode: { type: 'string', enum: ['grid', 'row', 'column'] },
    columns: { type: 'integer', description: 'Number of columns for mode grid (default: roughly square).' },
    gap: { type: 'number', description: 'Gap in pixels (default 24).' },
    x: { type: 'number' }, y: { type: 'number' },
  },
  required: ['ids', 'mode'],
  additionalProperties: false,
};

export const TIDY_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    ids: {
      type: 'array', items: { type: 'string' },
      description: 'Only tidy up these items (a frame counts with its content; an item in a frame brings the whole frame along). Omit it to tidy all diagrams on the board.',
    },
    direction: {
      type: 'string', enum: ['auto', 'right', 'down'],
      description: 'Reading direction: right = left to right, down = top to bottom, auto = per diagram whatever fits a landscape layout better (default).',
    },
    route: {
      type: 'string', enum: ['elbow', 'straight', 'keep'],
      description: 'Routing of the arrows in the tidied diagrams: elbow = right angles with bends (default), straight = straight, keep = leave them as they are.',
    },
    colors: {
      type: 'boolean',
      description: 'Color the arrows (default false): arrows from the same item get the same color; arrows that cross, run side by side or arrive at the same item get different ones. Overwrites existing arrow colors.',
    },
  },
  additionalProperties: false,
};

const CARDINALITY = { type: 'string', enum: ['1:1', '1:n', 'n:1', 'n:m'], description: 'Cardinality from “from” to “to”: 1:1, 1:n (one row in from belongs to many in to), n:1 or n:m.' };
const NOTATION = { type: 'string', enum: ['crow', 'chen', 'minmax'], description: 'How cardinality is drawn: crow = crow\'s foot (default), chen = 1 / n / m at the ends (relationship name in a diamond), minmax = (min,max).' };

export const ER_MODEL_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    title: { type: 'string', description: 'Title. Adds a frame (group) around the whole model, e.g. “ER model shop”.' },
    sql: { type: 'string', description: 'Instead of tables/relations: CREATE TABLE statements (MySQL, PostgreSQL, SQLite …). Primary and foreign keys become tables with relationships.' },
    tables: {
      type: 'array',
      description: 'The tables (entities) with their columns (attributes).',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Table name, e.g. “customer”.' },
          color: { type: 'string', enum: [...HUES], description: 'Color of the header row (default blue).' },
          description: { type: 'string', description: 'Description in the table\'s details.' },
          columns: {
            type: 'array',
            description: 'The columns (attributes) of the table, in the order they should appear.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'Column name, e.g. “customer_id”.' },
                type: { type: 'string', description: 'SQL data type, e.g. INT, VARCHAR(100), DATE (default TEXT).' },
                pk: { type: 'boolean', description: 'Primary key (several = composite key).' },
                not_null: { type: 'boolean', description: 'Required (NOT NULL).' },
                unique: { type: 'boolean', description: 'Unique (UNIQUE).' },
                references: { type: 'string', description: 'Foreign key as “table.column”. A relationship is created automatically (the referenced table is the 1 side).' },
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
      description: 'Additional relationships (those from `references` are created automatically). For n:m, better create a junction table with two foreign keys.',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', description: 'Name of the table on one side.' },
          to: { type: 'string', description: 'Name of the table on the other side.' },
          from_column: { type: 'string', description: 'Column in from whose row the relationship attaches to (usually the primary key).' },
          to_column: { type: 'string', description: 'Column in to (usually the foreign key).' },
          cardinality: CARDINALITY,
          optional: { type: 'boolean', description: 'The “many” or second side may also have none (0 instead of 1 as the minimum).' },
          label: { type: 'string', description: 'Name of the relationship, e.g. “orders”.' },
        },
        required: ['from', 'to', 'cardinality'],
        additionalProperties: false,
      },
    },
    notation: NOTATION,
    direction: { type: 'string', enum: ['right', 'down'], description: 'Layout: right = the 1 sides on the left (default), down = on top.' },
    at: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'], additionalProperties: false, description: 'Top-left corner. Without it: below the existing content.' },
    rightOf: { type: 'string', description: 'Place it to the right of this item.' },
    below: { type: 'string', description: 'Place it below this item.' },
  },
  additionalProperties: false,
};

const DAY = { type: 'string', description: 'Date as YYYY-MM-DD, e.g. 2027-03-15.' };

export const TIMELINE_INPUT = {
  type: 'object',
  properties: {
    from: { ...DAY, description: 'Only what is on or after this day (YYYY-MM-DD). Omit it for no lower limit.' },
    to: { ...DAY, description: 'Only what is on or before this day (YYYY-MM-DD). Omit it for no upper limit.' },
  },
  additionalProperties: false,
};

export const SAVE_EVENTS_INPUT = {
  type: 'object',
  properties: {
    events: {
      type: 'array',
      description: 'Events to create (without id) or change (with id). When changing, only give the fields that change. At most 50 per call.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID of an existing event (from list_timeline) – omit it to create one.' },
          title: { type: 'string', description: 'Title, e.g. “Game release”, “Company founded”, “Gamescom trade fair” (at most 120 characters).' },
          date: { ...DAY, description: 'Date or first day (YYYY-MM-DD). Required when creating.' },
          end_date: { type: 'string', description: 'Last day of a period (YYYY-MM-DD); an empty text removes it.' },
          kind: { type: 'string', enum: ['milestone', 'event'], description: 'milestone = a milestone on one day (diamond on the timeline), event = an appointment or period. Default: milestone, event if end_date is given.' },
          color: { type: 'string', enum: ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'], description: 'Color (default purple for milestones, teal for events).' },
          description: { type: 'string', description: 'Description (at most 2000 characters).' },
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
    ids: {
      type: 'array', items: { type: 'string' }, minItems: 1,
      description: 'The items that become a group. A frame counts with its content; attached arrows belong to their items and don\'t need to be listed.',
    },
    title: { type: 'string', description: 'Title of the group frame (optional, e.g. “Login flow”).' },
    color: { type: 'string', enum: ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'teal', 'green', 'gray'], description: 'Color of the frame (default gray).' },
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
      description: 'Per connection, only the fields that should change.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID of the connection (from GET …/connections).' },
          if_version: { type: 'integer', description: 'The version you read (`version` when reading the item). If someone has changed the item since, nothing is saved and you get the new version – read again, then decide. Strongly recommended when you change other people\'s content.' },
          from: { type: 'string', description: 'New start: ID of an item.' },
          to: { type: 'string', description: 'New target: ID of an item.' },
          label: { type: 'string', description: 'Label; an empty text removes it.' },
          arrow: { type: 'boolean', description: 'Arrowhead at the target.' },
          dashed: { type: 'boolean', description: 'Dashed.' },
          color: { type: 'string', enum: [...HUES, 'auto'] },
          route: ROUTE,
          relation: RELATION_FIELD,
          bends: {
            type: 'array',
            maxItems: 20,
            description:
              'Your own bends in board coordinates, in order from start to target – use them to route an arrow yourself, e.g. around an item or along a certain path. ' +
              'A straight connection runs from bend to bend; a right-angled one (route elbow) runs through the points and only turns at right angles in between. The ends stay on their items. ' +
              'An empty list [] removes the bends – then it is routed automatically again.',
            items: {
              type: 'object',
              properties: { x: { type: 'number' }, y: { type: 'number' } },
              required: ['x', 'y'],
              additionalProperties: false,
            },
          },
          cardinality: { ...CARDINALITY, enum: [...CARDINALITY.enum, ''], description: 'Turns the connection into a relationship in the ER model (crow\'s feet at the ends instead of an arrowhead). An empty text "" turns it back into an arrow.' },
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
    ids: { type: 'array', items: { type: 'string' }, description: 'The items to move to the trash.' },
    keepConnections: { type: 'boolean', description: 'true = arrows on the deleted items stay (with a loose end). Default: they are deleted too.' },
  },
  required: ['ids'],
  additionalProperties: false,
};

/** Eine Datei von einer Web-Adresse holen und aufs Board legen – über die API und MCP, nicht im Chat. */
export const UPLOAD_URL_INPUT = {
  type: 'object',
  properties: {
    board_id: BOARD_ID,
    url: { type: 'string', description: 'Full, publicly reachable URL of the file (http or https), e.g. https://example.com/screenshot.png. Not a web page, nothing behind a sign-in.' },
    name: { type: 'string', description: 'File name with extension (e.g. main-menu.png), if it should differ from the one in the URL.' },
    title: { type: 'string', description: 'Title. For images and videos it appears as the caption (at most 200 characters).' },
    description: { type: 'string', description: 'Description in the item\'s details (at most 4000 characters).' },
    link: { type: 'string', description: 'Link stored on the item (http or https) – e.g. the page the image comes from.' },
    ...beside('the item', 'ID of an existing item'),
    frame: { type: 'string', description: 'Places the item at the next free spot in this frame (ID of the frame); the frame grows if needed.' },
    x: { type: 'number', description: 'Fixed position on the board. Without any placement, the item lands next to the previous uploads (rows of five).' },
    y: { type: 'number', description: 'See x.' },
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
