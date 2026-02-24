'use strict';
require('dotenv').config();

const express   = require('express');
const http      = require('http');
const { Server } = require('socket.io');
const { Pool }  = require('pg');
const cors      = require('cors');
const jwt       = require('jsonwebtoken');

/* ══════════════════════════════════════════
   CONFIG
══════════════════════════════════════════ */
const PORT       = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'rafqa_super_secret_change_me';
const DB_URL     = process.env.DATABASE_URL;

const COLORS = ['#5b8dee','#ff5f7e','#4ecb82','#f5c842','#b47bee','#f07a30','#30c0d4'];
function userColor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % COLORS.length;
  return COLORS[h];
}

/* ══════════════════════════════════════════
   APP SETUP
══════════════════════════════════════════ */
const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json({ limit: '15mb' })); // allow base64 images

/* ══════════════════════════════════════════
   DATABASE
══════════════════════════════════════════ */
const pool = new Pool({
  connectionString: DB_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

async function initDB() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id         SERIAL PRIMARY KEY,
        username   VARCHAR(50) UNIQUE NOT NULL,
        color      VARCHAR(20) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS posts (
        id         SERIAL PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        image      TEXT    NOT NULL,
        mood       VARCHAR(60) DEFAULT '',
        note       TEXT DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS likes (
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS comments (
        id         SERIAL PRIMARY KEY,
        post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text       TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_posts_created   ON posts(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_comments_postid ON comments(post_id);
      CREATE INDEX IF NOT EXISTS idx_likes_postid    ON likes(post_id);
    `);
    console.log('✓ Database ready');
  } finally {
    client.release();
  }
}

/* ══════════════════════════════════════════
   AUTH MIDDLEWARE
══════════════════════════════════════════ */
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(header.slice(7), JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/* ══════════════════════════════════════════
   HELPERS
══════════════════════════════════════════ */
// Build full post object with likes + comments
async function getPost(postId) {
  const result = await pool.query(`
    SELECT
      p.id, p.image, p.mood, p.note, p.created_at,
      u.username, u.color,
      COALESCE(
        json_agg(DISTINCT jsonb_build_object('user_id', l.user_id))
        FILTER (WHERE l.user_id IS NOT NULL), '[]'
      ) AS likes,
      COALESCE(
        json_agg(DISTINCT jsonb_build_object(
          'id', c.id,
          'text', c.text,
          'created_at', c.created_at,
          'username', cu.username,
          'color', cu.color
        )) FILTER (WHERE c.id IS NOT NULL), '[]'
      ) AS comments
    FROM posts p
    JOIN  users u  ON p.user_id = u.id
    LEFT JOIN likes    l  ON p.id = l.post_id
    LEFT JOIN comments c  ON p.id = c.post_id
    LEFT JOIN users    cu ON c.user_id = cu.id
    WHERE p.id = $1
    GROUP BY p.id, u.username, u.color
  `, [postId]);
  return result.rows[0] || null;
}

/* ══════════════════════════════════════════
   ROUTES
══════════════════════════════════════════ */

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', app: 'الرفقة API v2', time: new Date().toISOString() });
});

/* ── Auth ── */
app.post('/api/login', async (req, res) => {
  try {
    const raw = (req.body.username || '').trim().slice(0, 20);
    if (!raw) return res.status(400).json({ error: 'Username required' });

    const color = userColor(raw);
    let { rows } = await pool.query('SELECT * FROM users WHERE username = $1', [raw]);

    if (rows.length === 0) {
      ({ rows } = await pool.query(
        'INSERT INTO users (username, color) VALUES ($1, $2) RETURNING *',
        [raw, color]
      ));
    }

    const user  = rows[0];
    const token = jwt.sign(
      { id: user.id, username: user.username, color: user.color },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({ token, user: { id: user.id, username: user.username, color: user.color } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

/* ── Posts ── */
app.get('/api/posts', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        p.id, p.mood, p.note, p.created_at,
        u.username, u.color,
        COALESCE(
          json_agg(DISTINCT jsonb_build_object('user_id', l.user_id))
          FILTER (WHERE l.user_id IS NOT NULL), '[]'
        ) AS likes,
        COALESCE(
          json_agg(DISTINCT jsonb_build_object(
            'id', c.id,
            'text', c.text,
            'created_at', c.created_at,
            'username', cu.username,
            'color', cu.color
          )) FILTER (WHERE c.id IS NOT NULL), '[]'
        ) AS comments,
        left(p.image, 0) AS image_placeholder
      FROM posts p
      JOIN  users u  ON p.user_id = u.id
      LEFT JOIN likes    l  ON p.id = l.post_id
      LEFT JOIN comments c  ON p.id = c.post_id
      LEFT JOIN users    cu ON c.user_id = cu.id
      GROUP BY p.id, u.username, u.color
      ORDER BY p.created_at DESC
      LIMIT 50
    `);

    // Attach images separately (avoids huge JSON in single query)
    const withImages = await Promise.all(rows.map(async post => {
      const img = await pool.query('SELECT image FROM posts WHERE id = $1', [post.id]);
      return { ...post, image: img.rows[0]?.image || '' };
    }));

    res.json(withImages);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/posts', auth, async (req, res) => {
  try {
    const { image, mood, note } = req.body;
    if (!image) return res.status(400).json({ error: 'Image required' });

    const { rows } = await pool.query(
      'INSERT INTO posts (user_id, image, mood, note) VALUES ($1, $2, $3, $4) RETURNING id, created_at',
      [req.user.id, image, mood || '', note || '']
    );

    const post = {
      id: rows[0].id, image, mood: mood || '', note: note || '',
      created_at: rows[0].created_at,
      username: req.user.username, color: req.user.color,
      likes: [], comments: []
    };

    // Broadcast to all connected clients (without image to save bandwidth)
    io.emit('new_post', { ...post, image: post.image });
    res.status(201).json(post);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.delete('/api/posts/:id', auth, async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM posts WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    if (rowCount === 0) return res.status(403).json({ error: 'Not your post' });
    io.emit('delete_post', { post_id: parseInt(req.params.id) });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

/* ── Likes ── */
app.post('/api/posts/:id/like', auth, async (req, res) => {
  try {
    const postId = parseInt(req.params.id);
    const { rows } = await pool.query(
      'SELECT 1 FROM likes WHERE post_id = $1 AND user_id = $2',
      [postId, req.user.id]
    );

    if (rows.length > 0) {
      await pool.query('DELETE FROM likes WHERE post_id=$1 AND user_id=$2', [postId, req.user.id]);
      io.emit('unlike', { post_id: postId, user_id: req.user.id });
      res.json({ liked: false });
    } else {
      await pool.query('INSERT INTO likes (post_id, user_id) VALUES ($1,$2)', [postId, req.user.id]);
      io.emit('like', { post_id: postId, user_id: req.user.id, username: req.user.username });
      res.json({ liked: true });
    }
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

/* ── Comments ── */
app.post('/api/posts/:id/comments', auth, async (req, res) => {
  try {
    const text = (req.body.text || '').trim().slice(0, 500);
    if (!text) return res.status(400).json({ error: 'Text required' });

    const { rows } = await pool.query(
      'INSERT INTO comments (post_id, user_id, text) VALUES ($1,$2,$3) RETURNING id, created_at',
      [req.params.id, req.user.id, text]
    );

    const comment = {
      id: rows[0].id, post_id: parseInt(req.params.id), text,
      created_at: rows[0].created_at,
      username: req.user.username, color: req.user.color
    };

    io.emit('new_comment', comment);
    res.status(201).json(comment);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

/* ── User profile ── */
app.get('/api/users/:username', auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT u.id, u.username, u.color, u.created_at,
        COUNT(DISTINCT p.id)::int AS post_count,
        COUNT(DISTINCT l.post_id)::int AS total_likes
      FROM users u
      LEFT JOIN posts p ON p.user_id = u.id
      LEFT JOIN likes l ON l.post_id = p.id
      WHERE u.username = $1
      GROUP BY u.id
    `, [req.params.username]);
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

/* ══════════════════════════════════════════
   SOCKET.IO
══════════════════════════════════════════ */
io.on('connection', socket => {
  console.log(`Socket connected: ${socket.id}`);
  socket.on('disconnect', () => console.log(`Socket disconnected: ${socket.id}`));
});

/* ══════════════════════════════════════════
   START
══════════════════════════════════════════ */
initDB()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`\n🚀 الرفقة API running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to initialize DB:', err);
    process.exit(1);
  });
