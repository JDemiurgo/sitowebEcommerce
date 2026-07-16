require('dotenv').config();
const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const path = require('path');

const app = express();
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'cambia-questa-stringa-a-caso',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 1000 * 60 * 60 * 4, // sessione valida 4 ore
    httpOnly: true,
  },
}));
app.use(express.static(path.join(__dirname, 'public')));

// Pool di connessioni al database MySQL
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});

// ---------- GET /api/prodotti ----------
// Restituisce tutto il catalogo prodotti
app.get('/api/prodotti', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, nome, categoria, prezzo, immagine FROM prodotti ORDER BY id'
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ errore: 'Impossibile leggere il catalogo prodotti.' });
  }
});

// ---------- POST /api/ordini ----------
// Riceve i dati anagrafici del cliente + il carrello, salva tutto nel DB
// Body atteso:
// {
//   cliente: { nome, cognome, email, telefono, indirizzo, citta, cap },
//   items: [{ prodotto_id, quantita }, ...],
//   note: "opzionale"
// }
app.post('/api/ordini', async (req, res) => {
  const { cliente, items, note } = req.body;

  // Validazione minima lato server (non fidarsi mai solo del frontend)
  if (!cliente || !items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ errore: 'Dati ordine incompleti.' });
  }
  const campiObbligatori = ['nome', 'cognome', 'email', 'telefono', 'indirizzo', 'citta', 'cap'];
  for (const campo of campiObbligatori) {
    if (!cliente[campo] || String(cliente[campo]).trim() === '') {
      return res.status(400).json({ errore: `Campo mancante: ${campo}` });
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Inserisce il cliente
    const [clienteResult] = await connection.query(
      `INSERT INTO clienti (nome, cognome, email, telefono, indirizzo, citta, cap)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [cliente.nome, cliente.cognome, cliente.email, cliente.telefono,
       cliente.indirizzo, cliente.citta, cliente.cap]
    );
    const clienteId = clienteResult.insertId;

    // 2. Recupera i prezzi reali dal DB (mai fidarsi del prezzo mandato dal client)
    const prodottoIds = items.map(i => i.prodotto_id);
    const [prodottiRows] = await connection.query(
      `SELECT id, prezzo FROM prodotti WHERE id IN (${prodottoIds.map(() => '?').join(',')})`,
      prodottoIds
    );
    const prezzoMap = Object.fromEntries(prodottiRows.map(p => [p.id, Number(p.prezzo)]));

    let totale = 0;
    for (const item of items) {
      if (!prezzoMap[item.prodotto_id]) {
        throw new Error(`Prodotto ${item.prodotto_id} non trovato`);
      }
      totale += prezzoMap[item.prodotto_id] * item.quantita;
    }

    // 3. Inserisce la testata ordine
    const [ordineResult] = await connection.query(
      `INSERT INTO ordini (cliente_id, totale, note) VALUES (?, ?, ?)`,
      [clienteId, totale.toFixed(2), note || null]
    );
    const ordineId = ordineResult.insertId;

    // 4. Inserisce le righe di dettaglio
    for (const item of items) {
      await connection.query(
        `INSERT INTO ordini_dettaglio (ordine_id, prodotto_id, quantita, prezzo_unitario)
         VALUES (?, ?, ?, ?)`,
        [ordineId, item.prodotto_id, item.quantita, prezzoMap[item.prodotto_id]]
      );
    }

    await connection.commit();
    res.status(201).json({ ordineId, totale: totale.toFixed(2) });
  } catch (err) {
    await connection.rollback();
    console.error(err);
    res.status(500).json({ errore: 'Impossibile salvare l\'ordine.' });
  } finally {
    connection.release();
  }
});

// ---------- Middleware: richiede sessione admin attiva ----------
function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ errore: 'Accesso riservato: effettua il login amministratore.' });
}

// ---------- POST /api/admin/login ----------
app.post('/api/admin/login', (req, res) => {
  const { password } = req.body;
  if (password && password === process.env.ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    return res.json({ ok: true });
  }
  res.status(401).json({ errore: 'Password errata.' });
});

// ---------- POST /api/admin/logout ----------
app.post('/api/admin/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// ---------- GET /api/admin/session ----------
// Il frontend la usa per sapere se l'utente corrente è già loggato come admin
app.get('/api/admin/session', (req, res) => {
  res.json({ isAdmin: !!(req.session && req.session.isAdmin) });
});

// ---------- GET /api/ordini ----------
// Restituisce lo storico di tutti gli scontrini emessi (testata soltanto)
// PROTETTA: solo un amministratore loggato può leggerla
app.get('/api/ordini', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT o.id, o.totale, o.note, o.creato_il,
             c.nome, c.cognome, c.email, c.citta
      FROM ordini o
      JOIN clienti c ON c.id = o.cliente_id
      ORDER BY o.creato_il DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ errore: 'Impossibile leggere lo storico ordini.' });
  }
});

// ---------- GET /api/ordini/:id ----------
// Restituisce il dettaglio di un singolo scontrino: anagrafica cliente + righe prodotto
// PROTETTA: solo un amministratore loggato può leggerla
app.get('/api/ordini/:id', requireAdmin, async (req, res) => {
  try {
    const [[ordine]] = await pool.query(`
      SELECT o.id, o.totale, o.note, o.creato_il,
             c.nome, c.cognome, c.email, c.telefono, c.indirizzo, c.citta, c.cap
      FROM ordini o
      JOIN clienti c ON c.id = o.cliente_id
      WHERE o.id = ?
    `, [req.params.id]);

    if (!ordine) {
      return res.status(404).json({ errore: 'Scontrino non trovato.' });
    }

    const [righe] = await pool.query(`
      SELECT d.quantita, d.prezzo_unitario, p.nome AS prodotto
      FROM ordini_dettaglio d
      JOIN prodotti p ON p.id = d.prodotto_id
      WHERE d.ordine_id = ?
    `, [req.params.id]);

    res.json({ ...ordine, righe });
  } catch (err) {
    console.error(err);
    res.status(500).json({ errore: 'Impossibile leggere lo scontrino.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Emporio in ascolto su http://localhost:${PORT}`);
});