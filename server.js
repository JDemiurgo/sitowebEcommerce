require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');

const app = express();
app.use(express.json());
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

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Emporio in ascolto su http://localhost:${PORT}`);
});