  // ---------- Dati prodotti (caricati dal database via API) ----------
  let PRODUCTS = [];

  async function caricaProdotti(){
    grid.innerHTML = `<p style="color:var(--ink-soft);">Caricamento catalogo...</p>`;
    try {
      const res = await fetch('/api/prodotti');
      if(!res.ok) throw new Error('Risposta non valida dal server');
      const rows = await res.json();
      // adatta i nomi dei campi del DB (nome, prezzo, immagine, categoria) al formato usato dalla UI
      PRODUCTS = rows.map(p => ({
        id: p.id, name: p.nome, cat: p.categoria, price: Number(p.prezzo), img: p.immagine
      }));
      renderGrid();
    } catch (err) {
      console.error(err);
      grid.innerHTML = `<p style="color:var(--danger);">Impossibile caricare il catalogo dal database. Verifica che il server sia avviato.</p>`;
    }
  }

  const fmt = n => "€ " + n.toFixed(2).replace(".", ",");

  // ---------- Stato carrello ----------
  let cart = {}; // { productId: qty }

  function cartItems(){
    return Object.entries(cart)
      .filter(([,qty]) => qty > 0)
      .map(([id, qty]) => ({ product: PRODUCTS.find(p => p.id === Number(id)), qty }));
  }
  function cartTotal(){
    return cartItems().reduce((sum, i) => sum + i.product.price * i.qty, 0);
  }
  function cartCount(){
    return cartItems().reduce((sum, i) => sum + i.qty, 0);
  }

  // ---------- Render catalogo ----------
  const grid = document.getElementById("product-grid");
  function renderGrid(){
    grid.innerHTML = PRODUCTS.map(p => `
      <div class="card">
        <img class="card-img" src="${p.img}" alt="${p.name}" loading="lazy">
        <div class="card-body">
          <div class="card-cat">${p.cat}</div>
          <div class="card-name">${p.name}</div>
          <div class="card-foot">
            <span class="price-tag">${fmt(p.price)}</span>
            <button class="add-btn" data-id="${p.id}">Aggiungi</button>
          </div>
        </div>
      </div>
    `).join("");
  }
  caricaProdotti();

  grid.addEventListener("click", e => {
    const btn = e.target.closest(".add-btn");
    if(!btn) return;
    const id = Number(btn.dataset.id);
    cart[id] = (cart[id] || 0) + 1;
    renderAll();
    btn.textContent = "Aggiunto ✓";
    btn.classList.add("added");
    setTimeout(() => { btn.textContent = "Aggiungi"; btn.classList.remove("added"); }, 900);
  });

  // ---------- Render carrello ----------
  const drawerItems = document.getElementById("drawer-items");
  const drawerSubtotal = document.getElementById("drawer-subtotal");
  const cartCountEl = document.getElementById("cart-count");
  const goCheckoutBtn = document.getElementById("go-checkout");
  const navCheckout = document.getElementById("nav-checkout");
  const cartBtn = document.getElementById("open-cart");

  function renderCart(){
    const items = cartItems();
    if(items.length === 0){
      drawerItems.innerHTML = `<div class="drawer-empty">Il carrello è vuoto.<br>Aggiungi qualche prodotto dal catalogo.</div>`;
      goCheckoutBtn.disabled = true;
    } else {
      drawerItems.innerHTML = items.map(({product, qty}) => `
        <div class="cart-row" data-id="${product.id}">
          <img src="${product.img}" alt="${product.name}">
          <div class="cart-row-info">
            <div class="cart-row-name">${product.name}</div>
            <div class="cart-row-price mono">${fmt(product.price)} cad.</div>
            <div class="qty-control">
              <button class="qty-btn" data-action="dec">−</button>
              <span class="qty-val">${qty}</span>
              <button class="qty-btn" data-action="inc">+</button>
            </div>
          </div>
          <button class="remove-link" data-action="remove">Rimuovi</button>
        </div>
      `).join("");
      goCheckoutBtn.disabled = false;
    }
    drawerSubtotal.textContent = fmt(cartTotal());
    cartCountEl.textContent = cartCount();
    navCheckout.style.display = items.length ? "inline-block" : "none";
  }

  drawerItems.addEventListener("click", e => {
    const row = e.target.closest(".cart-row");
    if(!row) return;
    const id = Number(row.dataset.id);
    const action = e.target.dataset.action;
    if(action === "inc") cart[id]++;
    if(action === "dec") cart[id] = Math.max(0, cart[id]-1);
    if(action === "remove") cart[id] = 0;
    renderAll();
  });

  function renderAll(){ renderCart(); renderSummary(); }

  // ---------- Apertura/chiusura carrello ----------
  const overlay = document.getElementById("overlay");
  const drawer = document.getElementById("drawer");
  function openCart(){ overlay.classList.add("open"); drawer.classList.add("open"); }
  function closeCart(){ overlay.classList.remove("open"); drawer.classList.remove("open"); }
  document.getElementById("open-cart").addEventListener("click", openCart);
  document.getElementById("close-cart").addEventListener("click", closeCart);
  overlay.addEventListener("click", closeCart);

  // ---------- Navigazione viste ----------
  function showView(name){
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    document.getElementById("view-" + name).classList.add("active");
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.view === name));
    document.getElementById("hero").style.display = name === "catalogo" ? "flex" : "none";
    cartBtn.style.display = (name === "storico" || name === "scontrino") ? "none" : "inline-flex";
  }
  document.querySelectorAll(".tab-btn").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));

  // ---------- Area riservata: login / logout / sessione ----------
  document.getElementById("open-admin").addEventListener("click", async () => {
    const res = await fetch('/api/admin/session');
    const { isAdmin } = await res.json();
    showView(isAdmin ? "storico" : "admin-login");
    if(isAdmin) caricaStorico();
  });

  document.getElementById("admin-login-form").addEventListener("submit", async e => {
    e.preventDefault();
    const password = e.target.password.value;
    const errBox = document.getElementById("admin-login-error");
    errBox.style.display = "none";
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      if(!res.ok){
        errBox.style.display = "block";
        return;
      }
      e.target.reset();
      showView("storico");
      caricaStorico();
    } catch (err) {
      console.error(err);
      errBox.textContent = "Errore di connessione al server.";
      errBox.style.display = "block";
    }
  });

  document.getElementById("admin-logout").addEventListener("click", async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    showView("catalogo");
  });

  // ---------- Storico ordini ----------
  const storicoList = document.getElementById("storico-list");

  async function caricaStorico(){
    storicoList.innerHTML = `<p style="color:var(--ink-soft);">Caricamento storico...</p>`;
    try {
      const res = await fetch('/api/ordini');
      if(res.status === 401){
        showView("admin-login");
        return;
      }
      if(!res.ok) throw new Error('Risposta non valida dal server');
      const ordini = await res.json();
      if(ordini.length === 0){
        storicoList.innerHTML = `<div class="storico-empty">Nessuno scontrino emesso finora.</div>`;
        return;
      }
      storicoList.innerHTML = ordini.map(o => `
        <div class="order-row" data-id="${o.id}">
          <div class="order-row-left">
            <span class="order-row-id">#EMP-${String(o.id).padStart(6,"0")}</span>
            <span class="order-row-cliente">${o.nome} ${o.cognome} · ${o.citta}</span>
            <span class="order-row-data">${new Date(o.creato_il).toLocaleString("it-IT")}</span>
          </div>
          <div class="order-row-totale">${fmt(Number(o.totale))}</div>
        </div>
      `).join("");
    } catch (err) {
      console.error(err);
      storicoList.innerHTML = `<p style="color:var(--danger);">Impossibile caricare lo storico dal database.</p>`;
    }
  }

  storicoList.addEventListener("click", e => {
    const row = e.target.closest(".order-row");
    if(!row) return;
    apriScontrino(row.dataset.id);
  });

  async function apriScontrino(id){
    const box = document.getElementById("receipt-box");
    box.innerHTML = `<p style="color:var(--ink-soft); text-align:center;">Caricamento...</p>`;
    showView("scontrino");
    try {
      const res = await fetch('/api/ordini/' + id);
      if(!res.ok) throw new Error('Scontrino non trovato');
      const o = await res.json();
      box.innerHTML = `
        <div class="receipt-head">
          <div class="logo-r">EMPORIO</div>
          <div class="sub">Scontrino #EMP-${String(o.id).padStart(6,"0")}</div>
          <div class="sub">${new Date(o.creato_il).toLocaleString("it-IT")}</div>
        </div>
        <hr>
        ${o.righe.map(r => `
          <div class="receipt-line item-name"><span>${r.prodotto}</span></div>
          <div class="receipt-line"><span>${r.quantita} x ${fmt(Number(r.prezzo_unitario))}</span><span>${fmt(r.quantita * Number(r.prezzo_unitario))}</span></div>
        `).join("")}
        <hr>
        <div class="receipt-total"><span>TOTALE</span><span>${fmt(Number(o.totale))}</span></div>
        <hr>
        <div class="receipt-line"><span>Cliente</span></div>
        <div class="receipt-line"><span>${o.nome} ${o.cognome}</span></div>
        <div class="receipt-line"><span>${o.indirizzo}, ${o.citta} (${o.cap})</span></div>
        <div class="receipt-line"><span>${o.email}</span></div>
        ${o.note ? `<div class="receipt-line"><span>Note: ${o.note}</span></div>` : ""}
        <div class="receipt-foot">Grazie per il tuo acquisto da Emporio</div>
      `;
    } catch (err) {
      console.error(err);
      box.innerHTML = `<p style="color:var(--danger); text-align:center;">Impossibile caricare lo scontrino.</p>`;
    }
  }

  document.getElementById("back-to-storico").addEventListener("click", () => showView("storico"));
  document.getElementById("go-checkout").addEventListener("click", () => { closeCart(); showView("checkout"); });
  document.getElementById("back-to-catalogo").addEventListener("click", () => showView("catalogo"));

  // ---------- Riepilogo checkout ----------
  const summaryLines = document.getElementById("summary-lines");
  const summaryTotal = document.getElementById("summary-total");
  function renderSummary(){
    const items = cartItems();
    summaryLines.innerHTML = items.map(({product, qty}) => `
      <div class="summary-line">
        <span>${product.name} × ${qty}</span>
        <span class="amount">${fmt(product.price * qty)}</span>
      </div>
    `).join("") || `<div class="summary-line"><span>Nessun prodotto nel carrello</span></div>`;
    summaryTotal.textContent = fmt(cartTotal());
  }

  // ---------- Validazione anagrafica cliente ----------
  const form = document.getElementById("customer-form");
  const validators = {
    nome: v => v.trim().length >= 2,
    cognome: v => v.trim().length >= 2,
    email: v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()),
    telefono: v => /^[0-9+\s]{6,}$/.test(v.trim()),
    cap: v => /^[0-9]{5}$/.test(v.trim()),
    indirizzo: v => v.trim().length >= 3,
    citta: v => v.trim().length >= 2,
  };

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if(cartCount() === 0){
      alert("Il carrello è vuoto: aggiungi almeno un prodotto prima di confermare l'ordine.");
      showView("catalogo");
      return;
    }
    let valid = true;
    Object.entries(validators).forEach(([field, check]) => {
      const wrapper = form.querySelector(`[data-field="${field}"]`);
      const input = form.querySelector(`[name="${field}"]`);
      const ok = check(input.value);
      wrapper.classList.toggle("invalid", !ok);
      if(!ok) valid = false;
    });
    if(!valid) return;

    const data = Object.fromEntries(new FormData(form).entries());
    const submitBtn = form.querySelector(".submit-order");
    submitBtn.disabled = true;
    submitBtn.textContent = "Invio in corso...";

    try {
      const res = await fetch('/api/ordini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cliente: {
            nome: data.nome, cognome: data.cognome, email: data.email,
            telefono: data.telefono, indirizzo: data.indirizzo,
            citta: data.citta, cap: data.cap
          },
          items: cartItems().map(i => ({ prodotto_id: i.product.id, quantita: i.qty })),
          note: data.note || null
        })
      });

      if(!res.ok){
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.errore || 'Errore durante il salvataggio dell\'ordine.');
      }

      const result = await res.json();
      document.getElementById("order-id").textContent = "#EMP-" + String(result.ordineId).padStart(6, "0");
      document.getElementById("confirm-text").textContent =
        `Grazie ${data.nome}! Il tuo ordine (totale ${fmt(Number(result.totale))}) sarà spedito a ${data.indirizzo}, ${data.citta} (${data.cap}). Una conferma sarà inviata a ${data.email}.`;
      showView("confirm");
      cart = {};
      renderAll();
      form.reset();
    } catch (err) {
      console.error(err);
      alert("Si è verificato un errore nel salvataggio dell'ordine sul database. Riprova.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Conferma ordine";
    }
  });

  document.getElementById("new-order").addEventListener("click", () => showView("catalogo"));

  renderAll();