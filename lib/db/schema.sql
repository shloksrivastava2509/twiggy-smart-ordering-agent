-- Twiggy database schema (plan section 2.3, plus amendment L2 on carts).
-- Safe to run repeatedly: every statement uses IF NOT EXISTS.
-- Tables are listed in dependency order, so each foreign key points backwards.

CREATE TABLE IF NOT EXISTS users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Lowercased so the unique constraint cannot be bypassed by case. Null for eval users.
  email           text UNIQUE CHECK (email = lower(email)),
  password_hash   text,
  name            text,
  is_eval         boolean NOT NULL DEFAULT false,
  diet            text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens       text[] NOT NULL DEFAULT '{}',
  other_allergens text[] NOT NULL DEFAULT '{}',
  city            text NOT NULL
                  CHECK (city IN ('Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune')),
  address_line    text,
  lat             double precision,
  lng             double precision,
  budget_inr      integer NOT NULL DEFAULT 2000 CHECK (budget_inr BETWEEN 1 AND 100000),
  eta_cap_minutes integer,
  food_notes      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('session', 'mcp', 'eval')),
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz,
  last_used_at timestamptz
);

CREATE INDEX IF NOT EXISTS tokens_user_id_idx ON tokens (user_id);

CREATE TABLE IF NOT EXISTS restaurants (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  city        text NOT NULL,
  cuisine     text NOT NULL,
  description text NOT NULL,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  rating      double precision NOT NULL,
  open_hours  text NOT NULL,
  is_open     boolean NOT NULL,
  price_band  smallint NOT NULL
);

CREATE INDEX IF NOT EXISTS restaurants_city_idx ON restaurants (city);

CREATE TABLE IF NOT EXISTS dishes (
  id            text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants (id),
  name          text NOT NULL,
  veg_type      text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly boolean NOT NULL,
  -- The dataset README says 1 to 5, but the data contains 0.
  spice_level   smallint NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens     text[] NOT NULL DEFAULT '{}',
  price         integer NOT NULL,
  prep_minutes  integer NOT NULL,
  rating        double precision NOT NULL
);

CREATE INDEX IF NOT EXISTS dishes_restaurant_id_idx ON dishes (restaurant_id);

-- One row per user, created with the user, so SELECT ... FOR UPDATE always has a row to lock.
CREATE TABLE IF NOT EXISTS carts (
  user_id         uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  restaurant_id   text REFERENCES restaurants (id),
  version         integer NOT NULL DEFAULT 0,
  -- Allergens and a stricter diet stated in chat (amendment L2). Cleared when an order is placed or the user empties the cart.
  extra_allergens text[] NOT NULL DEFAULT '{}',
  extra_diet      text CHECK (extra_diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id  uuid NOT NULL REFERENCES carts (user_id) ON DELETE CASCADE,
  dish_id  text NOT NULL REFERENCES dishes (id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  PRIMARY KEY (user_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id                 text PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  cart_version       integer NOT NULL,
  restaurant_id      text NOT NULL REFERENCES restaurants (id),
  items              jsonb NOT NULL,
  subtotal           integer NOT NULL,
  gst                integer NOT NULL,
  delivery_fee       integer NOT NULL,
  total              integer NOT NULL,
  eta_minutes        integer NOT NULL,
  needs_second       boolean NOT NULL DEFAULT false,
  limit_inr          integer NOT NULL,
  second_prompted_at timestamptz,
  max_total          integer,
  budget_mode        text CHECK (budget_mode IN ('strict', 'flexible')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL,
  used_at            timestamptz,
  -- No foreign key: orders already references confirmations, and a key in both
  -- directions would make the two inserts depend on each other.
  order_id           text
);

CREATE INDEX IF NOT EXISTS confirmations_user_created_idx ON confirmations (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS orders (
  id               text PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  restaurant_id    text NOT NULL REFERENCES restaurants (id),
  -- UNIQUE is the backstop against placing one confirmation twice; the row lock is the main guard.
  confirmation_id  text NOT NULL UNIQUE REFERENCES confirmations (id),
  subtotal         integer NOT NULL,
  gst              integer NOT NULL,
  delivery_fee     integer NOT NULL,
  total            integer NOT NULL,
  payment_method   text NOT NULL DEFAULT 'COD' CHECK (payment_method = 'COD'),
  delivery_address text,
  lat              double precision,
  lng              double precision,
  eta_minutes      integer NOT NULL,
  placed_at        timestamptz NOT NULL DEFAULT now(),
  cancelled_at     timestamptz,
  cancel_reason    text
);

CREATE INDEX IF NOT EXISTS orders_user_placed_idx ON orders (user_id, placed_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  order_id   text NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  dish_id    text NOT NULL REFERENCES dishes (id),
  name       text NOT NULL,
  quantity   integer NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  unit_price integer NOT NULL,
  PRIMARY KEY (order_id, dish_id)
);

-- Messages to Genie, counted per user (lib/domain/chat-limit.ts). One row per user.
CREATE TABLE IF NOT EXISTS chat_usage (
  user_id      uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  minute_start timestamptz NOT NULL DEFAULT now(),
  minute_count integer NOT NULL DEFAULT 1,
  day_start    timestamptz NOT NULL DEFAULT now(),
  day_count    integer NOT NULL DEFAULT 1
);
