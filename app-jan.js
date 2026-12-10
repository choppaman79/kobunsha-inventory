
// ===================== 設定 =====================
const MEMBERS = ["仙波","山崎","田中","落合","川野","迫","佐藤","二神","森重","小鷹","山根","熊澤"];
const CATEGORIES = ["神具","仏具","神向き用品","チェーン","防災用品","清掃用品","その他"];
const COLLECTION = "inventory_products"; // 予定管理アプリのコレクションとは別名にして衝突を防止
const MOVEMENTS_COLLECTION = "inventory_movements"; // Phase2: 入出庫履歴

const auth = firebase.auth();
const db = firebase.firestore();
auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);

let allProducts = [];
let bulkMode = false;
const bulkSelected = new Set();
const historySelected = new Set();
const slipSelected = new Set();
const STOCKTAKES = "inventory_stocktakes";
const FESTIVALS = "inventory_festival_plans";
const DISASTER_PRODUCTS = "inventory_disaster_products";
const DISASTER_MOVEMENTS = "inventory_disaster_movements";
let stocktakeRecord = null, festivalRecord = null, disasterProducts = [], disasterMovements = [];
let allMovements = [];
let allSlips = [];
let activeCategory = "すべて";
let editingId = null;
let movingProductId = null;
let currentStaffName = "";
let qrProductId = null;
let currentSlipItems = []; // 伝票作成中の品目リスト
let openSlipId = null;     // 現在開いている伝票詳細のID
const SLIPS_COLLECTION = "inventory_slips"; // Phase2追加: 出荷/入荷伝票

// ---- Phase4: 発注管理・在庫僅少の自動通知 ----
const ORDERS_COLLECTION = "inventory_orders";
let allOrders = [];
let currentOrderItems = []; // 発注作成中の品目リスト
let openOrderId = null;
let previousLowStockIds = null; // 直近の「発注が必要な在庫僅少商品」ID集合（差分検知用。nullは未計算＝初回）
let browserNotifyEnabled = false;

// ---- Phase3: カメラスキャン関連 ----
let scanStream = null;
let scanRAF = null;
let scanMode = "global"; // "global" または "slip-item"
let pendingHashHandled = false;
let pendingSlipScanCode = null; // 商品QRと伝票別の検品QRを照合
let inspectedLabelTokens = new Set();
let slipScannerActive = false;
let slipScannerIdleTimer = null;

// ===================== 初期化 =====================
function init() {
  const loginSelect = document.getElementById("loginName");
  MEMBERS.forEach(name => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    loginSelect.appendChild(opt);
  });

  [document.getElementById("regCategory"), document.getElementById("editCategory")].forEach(sel => {
    CATEGORIES.forEach(cat => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      sel.appendChild(opt);
    });
  });

  renderCategoryChips();
  initWorkModules();
  initPilotTools();
  initOpeningStockTools();
  initInventoryTools();
  initIncomingWait();
  initInvoicePdfImport();
  initProductLabelSizes();
  initLabelPrinterGuide();
  initBarcodeTransferTools();
  initPhoneReception();
  initShippingPolicy();
  initSlipUpgrade();

  document.getElementById("loginBtn").addEventListener("click", handleLogin);
  document.getElementById("logoutBtn").addEventListener("click", () => auth.signOut());
  document.getElementById("searchBox").addEventListener("input", renderProductList);
  document.getElementById("openAddBtn").addEventListener("click", () => switchTab("register"));
  document.getElementById("regSubmitBtn").addEventListener("click", handleRegisterSubmit);

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("editCancelBtn").addEventListener("click", closeEditModal);
  document.getElementById("editSaveBtn").addEventListener("click", handleEditSave);
  document.getElementById("editDeleteBtn").addEventListener("click", handleEditDelete);
  document.getElementById("editOverlay").addEventListener("click", (e) => {
    if (e.target.id === "editOverlay") closeEditModal();
  });

  // ---- Phase2: 入出庫モーダル ----
  document.getElementById("moveCancelBtn").addEventListener("click", closeMoveModal);
  document.getElementById("moveSaveBtn").addEventListener("click", handleMoveSave);
  document.getElementById("moveOverlay").addEventListener("click", (e) => {
    if (e.target.id === "moveOverlay") closeMoveModal();
  });
  document.querySelectorAll(".move-type-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".move-type-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("moveType").value = btn.dataset.type;
    });
  });

  // ---- Phase2: 入出庫履歴タブ ----
  document.getElementById("historySearchBox").addEventListener("input", renderHistoryList);

  // ---- Phase2: QRモーダル ----
  document.getElementById("qrCloseBtn").addEventListener("click", closeQrModal);
  document.getElementById("qrPrintBtn").addEventListener("click", () => printProductQrLabel(qrProductId));
  document.getElementById("qrOverlay").addEventListener("click", (e) => {
    if (e.target.id === "qrOverlay") closeQrModal();
  });
  document.getElementById("qrBulkPrintBtn").addEventListener("click", openQrBulkPrint);
  document.getElementById("posCsvBtn").addEventListener("click", exportPosProducts);
  document.getElementById("qrBulkCloseBtn").addEventListener("click", () => {
    document.getElementById("qrBulkOverlay").classList.remove("show");
  });
  document.getElementById("qrBulkPrintOkBtn").addEventListener("click", () => {
    document.body.classList.add("label-print");
    document.body.classList.remove("slip-print", "work-print", "order-print", "prepared-print");
    applyLabelPaperSize();
    setTimeout(() => window.print(), 150);
  });
  document.getElementById("qrBulkOverlay").addEventListener("click", (e) => {
    if (e.target.id === "qrBulkOverlay") document.getElementById("qrBulkOverlay").classList.remove("show");
  });

  // ---- Phase2: エクセル一括登録 ----
  document.getElementById("excelFileInput").addEventListener("change", handleExcelFile);
  document.getElementById("excelImportBtn").addEventListener("click", handleExcelImport);

  // ---- Phase2: 伝票（出荷/入荷）----
  document.getElementById("slipCreateOutBtn").addEventListener("click", () => openManualShippingForm());
  document.getElementById("slipCreateInBtn").addEventListener("click", () => openSlipCreateModal("in"));
  document.querySelectorAll(".slip-filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".slip-filter-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      renderSlipList(btn.dataset.filter);
    });
  });
  document.getElementById("slipCreateCancelBtn").addEventListener("click", closeSlipCreateModal);
  document.getElementById("slipCreateSaveBtn").addEventListener("click", handleSlipCreateSave);
  document.getElementById("slipCreateOverlay").addEventListener("click", (e) => {
    if (e.target.id === "slipCreateOverlay") closeSlipCreateModal();
  });
  document.getElementById("slipItemAddBtn").addEventListener("click", handleSlipItemAdd);
  document.getElementById("slipItemProduct").addEventListener("change", handleSlipItemProductChange);
  document.getElementById("slipItemCodeInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSlipItemCodeLookup();
    }
  });
  document.getElementById("slipItemQty").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSlipItemAdd();
    }
  });
  document.getElementById("slipItemQty").addEventListener("input", updateSlipItemAmountPreview);
  document.getElementById("slipItemPrice").addEventListener("input", updateSlipItemAmountPreview);

  document.getElementById("slipDetailCloseBtn").addEventListener("click", closeSlipDetailModal);
  document.getElementById("slipDetailPrintCheckBtn").addEventListener("click", () => printSlipSheet("check"));
  document.getElementById("slipDetailPrintDeliveryBtn").addEventListener("click", () => printSlipSheet("delivery"));
  document.getElementById("slipDetailCompleteBtn").addEventListener("click", handleSlipComplete);
  document.getElementById("slipDetailOverlay").addEventListener("click", (e) => {
    if (e.target.id === "slipDetailOverlay") closeSlipDetailModal();
  });
  document.getElementById("slipDetailScanBtn").addEventListener("click", () => openScanModal("slip-item"));
  document.getElementById("slipBluetoothModeBtn").addEventListener("click", () => setSlipScannerMode(!slipScannerActive));
  document.getElementById("slipScanFocusBtn").addEventListener("click", () => {
    if (!slipScannerActive) setSlipScannerMode(true);
    document.getElementById("slipItemScannerInput").focus();
  });
  document.getElementById("slipReceivingLabelBtn").addEventListener("click", () => printSlipReceivingLabels(openSlipId));
  document.getElementById("slipPickLabelBtn").addEventListener("click", () => printSlipPickLabels(openSlipId));

  // ---- Phase4: 発注管理 ----
  document.getElementById("lowStockCreateOrderBtn").addEventListener("click", handleCreateOrderFromLowStock);
  document.getElementById("orderNotifyBtn").addEventListener("click", handleEnableBrowserNotify);
  document.querySelectorAll(".order-filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".order-filter-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      renderOrderList(btn.dataset.filter);
    });
  });
  document.getElementById("orderCreateBtn").addEventListener("click", openSupplierOrder);
  document.getElementById("orderSupplierSelect").addEventListener("change", () => renderOrderList(getActiveOrderFilter()));
  document.getElementById("createSupplierOrderBtn").addEventListener("click", openSupplierOrder);
  document.getElementById("orderAddSupplierItemsBtn").addEventListener("click", addSupplierOrderItems);
  document.getElementById("orderCreateCancelBtn").addEventListener("click", closeOrderCreateModal);
  document.getElementById("orderCreateSaveBtn").addEventListener("click", handleOrderCreateSave);
  document.getElementById("orderCreateOverlay").addEventListener("click", (e) => {
    if (e.target.id === "orderCreateOverlay") closeOrderCreateModal();
  });
  document.getElementById("orderItemAddBtn").addEventListener("click", handleOrderItemAdd);
  document.getElementById("orderItemProduct").addEventListener("change", handleOrderItemProductChange);
  document.getElementById("orderItemCodeInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); handleOrderItemCodeLookup(); }
  });
  document.getElementById("orderItemQty").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); handleOrderItemAdd(); }
  });
  document.getElementById("orderDetailCloseBtn").addEventListener("click", closeOrderDetailModal);
  document.getElementById("orderDetailPrintBtn").addEventListener("click", () => { document.body.classList.add("order-print"); window.print(); });
  document.getElementById("orderMarkOrderedBtn").addEventListener("click", handleOrderMarkOrdered);
  document.getElementById("orderMarkReceivedBtn").addEventListener("click", handleOrderMarkReceived);
  document.getElementById("orderCancelBtn").addEventListener("click", handleOrderCancel);
  document.getElementById("orderDetailOverlay").addEventListener("click", (e) => {
    if (e.target.id === "orderDetailOverlay") closeOrderDetailModal();
  });

  // ---- Phase3: カメラスキャン ----
  document.getElementById("scanGlobalBtn").addEventListener("click", () => openScanModal("global"));
  document.getElementById("scanGlobalBtn2").addEventListener("click", () => openScanModal("global"));
  document.getElementById("scanCloseBtn").addEventListener("click", closeScanModal);
  document.getElementById("scanOverlay").addEventListener("click", (e) => {
    if (e.target.id === "scanOverlay") closeScanModal();
  });

  // ---- Phase3.5: ハンディスキャナー（キーボード入力）----
  ["scannerInput", "scannerInputSlips"].forEach(id => {
    document.getElementById(id).addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleScannerWedgeInput(e.target, "global");
      }
    });
  });
  document.getElementById("slipItemScannerInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      clearTimeout(slipScannerIdleTimer);
      handleScannerWedgeInput(e.target, "slip-item");
    }
  });
  document.getElementById("slipItemScannerInput").addEventListener("input", e => {
    clearTimeout(slipScannerIdleTimer);
    slipScannerIdleTimer = setTimeout(() => {
      if (slipScannerActive && resolveScannedProductId(e.target.value.trim())) handleScannerWedgeInput(e.target,"slip-item");
    }, 450);
  });

  auth.onAuthStateChanged(user => {
    if (user) {
      showApp(user);
    } else {
      showLogin();
    }
  });
}

// ===================== ログイン =====================
function handleLogin() {
  const name = document.getElementById("loginName").value;
  const password = document.getElementById("loginPassword").value;
  const errorEl = document.getElementById("loginError");
  errorEl.textContent = "";

  if (!name || !password) {
    errorEl.textContent = "名前とパスワードを入力してください";
    return;
  }

  const email = `${name}@koubunsha.com`;
  auth.signInWithEmailAndPassword(email, password)
    .catch(err => {
      errorEl.textContent = "ログインできませんでした。パスワードをご確認ください。";
      console.error(err);
    });
}

function showLogin() {
  document.getElementById("loginScreen").style.display = "flex";
  document.getElementById("appScreen").style.display = "none";
}

function showApp(user) {
  document.getElementById("loginScreen").style.display = "none";
  document.getElementById("appScreen").style.display = "block";
  const name = user.email.split("@")[0];
  currentStaffName = name;
  document.getElementById("whoAmI").textContent = `${name} さん`;
  subscribeProducts();
  subscribeMovements();
  handlePendingHash();
  subscribeSlips();
  subscribeOrders();
  subscribeDisaster();
  subscribePhoneReceipts();
  browserNotifyEnabled = (typeof Notification !== "undefined" && Notification.permission === "granted");
  updateNotifyBtnLabel();
}

// ===================== タブ切り替え =====================
function switchTab(tab, options={}) {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  document.getElementById("tabList").style.display = tab === "list" ? "block" : "none";
  document.getElementById("tabRegister").style.display = tab === "register" ? "block" : "none";
  document.getElementById("tabHistory").style.display = tab === "history" ? "block" : "none";
  document.getElementById("tabSlips").style.display = tab === "slips" ? "block" : "none";
  document.getElementById("tabOrders").style.display = tab === "orders" ? "block" : "none";
  ["stocktake","festival","disaster","phone"].forEach(t => { const panel = document.getElementById("tab" + t[0].toUpperCase() + t.slice(1)); if (panel) panel.style.display = tab === t ? "block" : "none"; });
  document.querySelectorAll("main > section").forEach(el => el.classList.toggle("print-target", el.style.display !== "none"));
  if (tab === "stocktake" && $w("stocktakeDate")) loadStocktake();
  if (tab === "festival" && $w("festivalMonth")) loadFestival();
  if (tab === "history") renderHistoryList();
  if (tab === "slips") { document.getElementById("incomingPanel").open=false; if(options.skipList)slipListDeferred=true;else{slipListDeferred=false;renderSlipList("all");} }
  if (tab === "orders") { renderLowStockAlert(); renderOrderList(getActiveOrderFilter()); }
  // ハンディスキャナーがすぐ使えるよう、該当タブの入力欄に自動でフォーカス
  if (tab === "list") setTimeout(() => document.getElementById("scannerInput").focus(), 50);
  if (tab === "slips") setTimeout(() => document.getElementById("scannerInputSlips").focus(), 50);
}

// ===================== 商品データ購読 =====================
function subscribeProducts() {
  db.collection(COLLECTION).orderBy("name").onSnapshot(snapshot => {
    allProducts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    refreshInvoiceProductNames();
    incomingRefreshProducts();
    renderDisaster();
    phoneRenderProducts();
    renderShippingPolicy();
    renderCategoryChips();
    refreshOrderSupplierOptions();
    renderSummary();
    renderProductList();
    renderStocktake(); refreshFestivalStockDisplay();
    checkLowStockAutoNotify();
    if (document.getElementById("tabOrders").style.display !== "none") renderLowStockAlert();
    handlePendingHash();
  }, err => {
    console.error(err);
    showToast("データの取得に失敗しました");
  });
}

// ===================== カテゴリチップ =====================
function renderCategoryChips() {
  const wrap = document.getElementById("categoryChips");
  wrap.innerHTML = "";
  const categories = [...new Set([...CATEGORIES, ...allProducts.map(p => categoryLabel(p.category)).filter(Boolean)])];
  ["すべて", ...categories].forEach(cat => {
    const chip = document.createElement("button");
    chip.className = "chip" + (cat === activeCategory ? " active" : "");
    chip.textContent = cat;
    chip.addEventListener("click", () => {
      activeCategory = cat;
      renderCategoryChips();
      renderProductList();
    });
    wrap.appendChild(chip);
  });
}

// ===================== サマリー =====================
function renderSummary() {
  const total = allProducts.length;
  const lowCount = allProducts.filter(p => Number(p.currentStock) <= Number(p.minStock)).length;
  const wrap = document.getElementById("summaryRow");
  wrap.innerHTML = `
    <div class="summary-card">
      <div class="num">${total}</div>
      <div class="lbl">登録商品数</div>
    </div>
    <div class="summary-card ${lowCount > 0 ? "warn" : ""}">
      <div class="num">${lowCount}</div>
      <div class="lbl">在庫僅少</div>
    </div>
  `;
}

// ===================== 商品一覧 =====================
function renderProductList() {
  const keyword = document.getElementById("searchBox").value.trim().toLowerCase();
  const listEl = document.getElementById("productList");
  const emptyEl = document.getElementById("emptyState");

  let items = allProducts.filter(p => {
    const matchCat = activeCategory === "すべて" || categoryLabel(p.category) === activeCategory;
    const matchKeyword = !keyword || [p.name, p.code, p.supplier, p.barcode, ...(p.barcodeAliases || [])].some(value => String(value || "").toLowerCase().includes(keyword));
    return matchCat && matchKeyword;
  });

  items = inventorySortProducts(items);
  listEl.innerHTML = "";
  emptyEl.style.display = items.length === 0 ? "block" : "none";
  document.getElementById("productListCount").textContent = `表示：${items.length}商品`;
  if (items.length) {
    const table = document.createElement("table");
    table.className = "inventory-grid";
    table.innerHTML = `<caption class="visually-hidden">商品在庫一覧</caption><thead><tr>
      ${bulkMode ? '<th scope="col" class="inventory-select">選択</th>' : ''}
      <th scope="col" class="inventory-code">商品コード</th>
      <th scope="col" class="inventory-name">商品名</th>
      <th scope="col" class="inventory-stock">現在庫数</th>
      <th scope="col" class="inventory-change">最終在庫変更<br>日時・担当者・増減数</th>
      <th scope="col" class="inventory-incoming">入荷予定<br>未入荷数</th>
      <th scope="col" class="inventory-unit">単位</th>
      <th scope="col" class="inventory-price">単価</th>
      <th scope="col" class="inventory-action">操作</th>
    </tr></thead>`;
    const tbody = document.createElement("tbody");
    items.forEach(p => {
      const isLow = Number(p.currentStock ?? 0) <= Number(p.minStock ?? 0);
      const id = escapeHtml(p.id);
      const row = document.createElement("tr");
      row.className = isLow ? "inventory-low" : "";
      row.innerHTML = `
        ${bulkMode ? `<td class="inventory-select"><input type="checkbox" class="bulk-check" data-id="${id}" ${bulkSelected.has(p.id) ? "checked" : ""} aria-label="${escapeHtml(p.name || '')}を選択"></td>` : ''}
        <td class="inventory-code">${escapeHtml(p.code || "―")}</td>
        <td class="inventory-name"><span class="inventory-product-name">${escapeHtml(p.name || "商品名未登録")}</span>
          <details class="inventory-details"><summary>詳細</summary><dl>
            <dt>色</dt><dd>${escapeHtml(p.color || "―")}</dd>
            <dt>最終在庫更新</dt><dd>${escapeHtml(inventoryStockDate(p))}</dd>
            <dt>現在の残数</dt><dd>${Number(p.currentStock ?? 0).toLocaleString("ja-JP")}${escapeHtml(p.unit || "")}</dd>
            <dt>バーコード</dt><dd>${escapeHtml(p.barcode || "未登録")}</dd>
            <dt>仕入れ先</dt><dd>${escapeHtml(p.supplier || "―")}</dd>
            <dt>ロット</dt><dd>${escapeHtml(p.lot || "―")}</dd>
            <dt>1箱の入数</dt><dd>${Number(p.disasterPackSize||1)}${escapeHtml(p.unit||"個")}</dd>
            <dt>分類</dt><dd>${escapeHtml(categoryLabel(p.category) || "未分類")}</dd>
            <dt>備考</dt><dd>${escapeHtml(p.note || "―")}</dd>
            <dt>僅少ライン</dt><dd>${Number(p.minStock || 0).toLocaleString("ja-JP")}${escapeHtml(p.unit || "")}</dd>
          </dl></details>
        </td>
        <td class="inventory-stock"><strong>${Number(p.currentStock ?? 0).toLocaleString("ja-JP")}</strong>${isLow ? '<span class="inventory-low-label">在庫僅少</span>' : ''}</td>
        <td class="inventory-change">${inventoryChangeHtml(p)}</td>
        <td class="inventory-incoming"><strong>${incomingQtyText(p.id)}</strong><small>予定日：${escapeHtml(incomingDateText(p.id))}</small></td>
        <td class="inventory-unit">${escapeHtml(p.unit || "―")}</td>
        <td class="inventory-price">¥${Number(p.price || 0).toLocaleString("ja-JP")}</td>
        <td class="inventory-action"><div class="inventory-buttons">
          <button type="button" class="btn-move" data-action="move" data-id="${id}">入出庫</button>
          <button type="button" class="btn-qr" data-id="${id}">JAN</button>
          <button type="button" class="inventory-edit edit-link" data-id="${id}">編集</button>
        </div></td>`;
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    listEl.appendChild(table);
  }

  listEl.querySelectorAll(".bulk-check").forEach(box => box.addEventListener("change", () => { if (box.checked) bulkSelected.add(box.dataset.id); else bulkSelected.delete(box.dataset.id); updateBulkButton(); }));
  listEl.querySelectorAll(".btn-move").forEach(btn => {
    btn.addEventListener("click", () => openMoveModal(btn.dataset.id));
  });
  listEl.querySelectorAll(".btn-qr").forEach(btn => {
    btn.addEventListener("click", () => openQrModal(btn.dataset.id));
  });
  listEl.querySelectorAll(".edit-link").forEach(link => {
    link.addEventListener("click", () => openEditModal(link.dataset.id));
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function labelTableCells(tbody) {
  if (!tbody) return;
  const headings = [...tbody.closest("table").querySelectorAll("thead th")].map(th => th.textContent.trim());
  tbody.querySelectorAll("tr").forEach(row => {
    [...row.children].forEach((cell, index) => { cell.dataset.label = headings[index] || ""; });
  });
}

// ===================== Phase2: 入出庫記録 =====================
function openMoveModal(id) {
  const p = allProducts.find(x => x.id === id);
  if (!p) return;
  movingProductId = id;
  document.getElementById("moveProductName").textContent = p.name || "";
  document.getElementById("moveCurrentStock").textContent = `現在庫：${p.currentStock ?? 0} ${p.unit || ""}`;
  document.getElementById("moveQty").value = 1;
  document.getElementById("moveNote").value = "";
  document.getElementById("moveType").value = "in";
  document.querySelectorAll(".move-type-btn").forEach(b => b.classList.toggle("active", b.dataset.type === "in"));
  document.getElementById("moveError").textContent = "";
  document.getElementById("moveOverlay").classList.add("show");
}

function closeMoveModal() {
  movingProductId = null;
  document.getElementById("moveOverlay").classList.remove("show");
}

function handleMoveSave() {
  if (!inventoryWritesAllowed()) return;
  if (!movingProductId) return;
  const product = allProducts.find(p => p.id === movingProductId);
  if (!product) return;

  const type = document.getElementById("moveType").value; // "in" or "out"
  const qty = Number(document.getElementById("moveQty").value);
  const note = document.getElementById("moveNote").value.trim();
  const errorEl = document.getElementById("moveError");
  errorEl.textContent = "";

  if (!qty || qty <= 0) {
    errorEl.textContent = "数量は1以上を入力してください";
    return;
  }

  const delta = type === "in" ? qty : -qty;
  const newStock = Number(product.currentStock || 0) + delta;

  if (type === "out" && newStock < 0) {
    errorEl.textContent = "現在庫数を超える出庫はできません";
    return;
  }

  const productRef = db.collection(COLLECTION).doc(movingProductId);
  const movementRef = db.collection(MOVEMENTS_COLLECTION).doc();

  db.runTransaction(async tx => {
    const operation=await requireNoActiveReset(tx);
    return tx.get(productRef).then(doc => {
      if (!doc.exists) throw new Error("商品が見つかりません");
      if(type==="out"){requireShippingActive(doc.data(),operation);if(shippingPaperBox(doc.data()))throw Error("紙製御み霊箱は出荷伝票でJAN検品後に出荷確定してください");}
      const latestStock = Number(doc.data().currentStock || 0);
      const latestNewStock = type === "in" ? latestStock + qty : latestStock - qty;
      if (type === "out" && latestNewStock < Number(doc.data().reservedStock||0)) throw new Error("在庫不足");
      tx.update(productRef, { currentStock: latestNewStock, ...inventoryStockAudit(latestStock,latestNewStock) });
      tx.set(movementRef, {
        productId: movingProductId,
        productName: product.name || "",
        category: categoryLabel(product.category) || "",
        unit: product.unit || "",
        type,
        qty,
        note,
        staff: currentStaffName,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
  }).then(() => {
    showToast(type === "in" ? "入庫を記録しました" : "出庫を記録しました");
    closeMoveModal();
  }).catch(err => {
    console.error(err);
    if (err.message === "在庫不足") {
      errorEl.textContent = "現在庫数を超える出庫はできません";
    } else {
      errorEl.textContent = err.message||"記録に失敗しました";
    }
  });
}

// ===================== Phase2: 入出庫履歴 =====================
function subscribeMovements() {
  db.collection(MOVEMENTS_COLLECTION).orderBy("createdAt", "desc").onSnapshot(snapshot => {
    allMovements = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    [...historySelected].forEach(id => { if (!allMovements.some(m => m.id === id)) historySelected.delete(id); });
    if (document.getElementById("tabHistory").style.display !== "none") {
      renderHistoryList();
    }
  }, err => {
    console.error(err);
  });
}

function renderHistoryList() {
  const keyword = document.getElementById("historySearchBox").value.trim().toLowerCase();
  const listEl = document.getElementById("historyList");
  const emptyEl = document.getElementById("historyEmptyState");

  const products = new Map(allProducts.map(p=>[p.id,p]));
  const items = allMovements.filter(m => !keyword || [m.productName,m.productCode,m.code,products.get(m.productId)?.code].some(v=>String(v||"").normalize("NFKC").toLowerCase().includes(keyword.normalize("NFKC"))));

  listEl.innerHTML = "";
  emptyEl.style.display = items.length === 0 ? "block" : "none";

  items.forEach(m => {
    const row = document.createElement("div");
    row.className = "history-row";
    const dt = m.createdAt && m.createdAt.toDate ? formatDateTime(m.createdAt.toDate()) : "―";
    const sign = m.type === "in" ? "+" : "−";
    const typeLabel = m.type === "in" ? "入庫" : "出庫";
    row.innerHTML = `
      <input type="checkbox" class="history-check" data-id="${m.id}" ${historySelected.has(m.id) ? "checked" : ""} aria-label="履歴を選択" style="width:20px;flex-shrink:0;">
      <div class="history-main">
        <div class="history-top">
          <span class="history-type ${m.type}">${typeLabel}</span>
          <span class="history-name">${escapeHtml(m.productName || "")}</span>
        </div>
        <div class="history-meta">${dt}　/　${escapeHtml(m.staff || "-")}さん${m.note ? "　/　" + escapeHtml(m.note) : ""}</div>
      </div>
      <div class="history-qty ${m.type}">${sign}${m.qty ?? 0}${escapeHtml(m.unit || "")}</div>
    `;
    listEl.appendChild(row);
  });
  listEl.querySelectorAll(".history-check").forEach(box => box.addEventListener("change", () => {
    if (box.checked) historySelected.add(box.dataset.id); else historySelected.delete(box.dataset.id);
    updateSelectionButtons();
  }));
  updateSelectionButtons();
}

function formatDateTime(date) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDateOnly(date) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

function todayDateInputValue() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatPostingDate(str) {
  return str ? str.replace(/-/g, "/") : "";
}

// ===================== Phase3: QR用URL生成・ハッシュルーティング =====================
function buildProductUrl(id) {
  return `${location.origin}${location.pathname}#product=${encodeURIComponent(id)}`;
}
function buildInspectionUrl(slipId, productId, itemIndex, unitIndex) {
  return `${location.origin}${location.pathname}#inspection=${encodeURIComponent(slipId)}&product=${encodeURIComponent(productId)}&item=${itemIndex}&unit=${unitIndex}`;
}
function buildSlipUrl(id) {
  return `${location.origin}${location.pathname.slice(0,location.pathname.lastIndexOf("/")+1)}s.html#${encodeURIComponent(id)}`;
}

function handlePendingHash() {
  if (pendingHashHandled) return;
  const hash = location.hash;
  if (!hash) return;
  const inspection = extractScannedId(hash);
  if (inspection.type === "inspection") {
    const slip = allSlips.find(x => x.id === inspection.slipId);
    if (slip) {
      pendingHashHandled = true;
      history.replaceState(null, "", location.pathname);
      switchTab("slips");
      openSlipDetailModal(slip.id);
      showToast("検品用QRです。商品QRと組み合わせて検品してください");
    }
    return;
  }
  const pm = hash.match(/#product=([^&]+)/);
  const sm = hash.match(/#(?:slip|s)=([^&]+)/);
  if (pm) {
    const id = decodeURIComponent(pm[1]);
    const p = allProducts.find(x => x.id === id);
    if (p) {
      pendingHashHandled = true;
      history.replaceState(null, "", location.pathname);
      openMoveModal(p.id);
    }
  } else if (sm && auth.currentUser) {
    pendingHashHandled = true;
    void openScannedSlip(decodeURIComponent(sm[1]), hash);
  }
}

let slipOpenRequest = 0;
async function openScannedSlip(id, sourceHash) {
  const user = auth.currentUser;
  if (!user) return;
  if (!id || id.length > 200 || id.includes("/") || id === "." || id === "..") {
    showToast("伝票のリンクが正しくありません");
    return;
  }
  const request = ++slipOpenRequest;
  const stillActive = () => request === slipOpenRequest && auth.currentUser === user && (!sourceHash || location.hash === sourceHash);
  try {
    if (!allSlips.some(s => s.id === id)) {
      const record = await db.collection(SLIPS_COLLECTION).doc(id).get();
      if (!stillActive()) return;
      if (!allSlips.some(s => s.id === id)) {
        if (!record.exists) return showToast("該当する伝票が見つかりません");
        allSlips = [{...record.data(), id}, ...allSlips];
      }
    }
    if (!stillActive()) return;
    if (document.getElementById("tabSlips").style.display === "none") switchTab("slips",{skipList:true});
    openSlipDetailModal(id);
    if (sourceHash) history.replaceState(null, "", location.pathname + location.search);
  } catch (err) {
    console.error(err);
    if (stillActive()) showToast("伝票を開けませんでした。通信状態を確認して再度お試しください");
  }
}

// ===================== Phase2: QRコード =====================
async function openQrModal(id) {
  qrProductId = id;
  try {
    const p = await ensureProductBarcode(id);
    if (qrProductId !== id) return;
    document.getElementById("qrProductName").textContent = p.name || "";
    document.getElementById("qrProductCode").textContent = p.barcode + "　売価 ¥" + Number(p.price || 0).toLocaleString("ja-JP");
    const box = document.getElementById("qrCanvasBox");
    box.replaceChildren(makeEanSvg(p.barcode));
    document.getElementById("qrOverlay").classList.add("show");
  } catch (err) { barcodeError(err); }
}

function closeQrModal() {
  qrProductId = null;
  document.getElementById("qrOverlay").classList.remove("show");
}

// QL-800: DK-1221 (23×23mm) と DK-1209 (62×29mm) に1枚ずつ印刷する。
function showBrotherLabelPreview(kind, title, count) {
  const area = document.getElementById("qrBulkPrintArea");
  area.classList.remove("brother-qr-mode", "brother-pick-mode", "brother-product-mode", "brother-product-small-mode");
  document.getElementById("productLabelSizeTools").hidden = true;
  area.classList.add(kind === "pick" ? "brother-pick-mode" : "brother-qr-mode");
  document.getElementById("qrBulkTitle").textContent = title;
  document.getElementById("qrBulkHint").textContent = `${count}枚／Brother QL-800・${kind === "pick" ? "DK-1209（62×29mm）" : "DK-1221（23×23mm）"}。PCでQL-800を選び、用紙サイズを合わせて倍率100%・ヘッダー／フッターなしで印刷してください。QRシールは四辺に2mmの余裕を確保しています。`;
  document.getElementById("qrBulkPrintOkBtn").disabled = false;
  document.getElementById("qrBulkOverlay").classList.add("show");
  updateLabelPrinterGuide();
}

function finishBrotherLabels(grid, kind, title, count) {
  const last = grid.querySelector(kind === "pick" ? ".brother-pick-label:last-child" : ".brother-qr-label:last-child");
  if (!last) return showToast("印刷対象のラベルがありません");
  last.classList.add("last-label");
  showBrotherLabelPreview(kind, title, count);
}

function printProductQrLabel(id) {
  if (!allProducts.some(p => p.id === id)) return;
  return renderProductLabels([{ id, qty: 1 }]);
}

function openQrBulkPrint() {
  const keyword = document.getElementById("searchBox").value.trim().normalize("NFKC").toLowerCase();
  const items = allProducts.filter(p =>
    (activeCategory === "すべて" || categoryLabel(p.category) === activeCategory) &&
    (!keyword || `${p.name || ""} ${p.code || ""} ${p.barcode || ""}`.normalize("NFKC").toLowerCase().includes(keyword))
  );
  if (!items.length) return showToast("印刷対象の商品がありません");
  return renderProductLabels(items.map(p => ({ id: p.id, qty: 1 })));
}


function printSlipReceivingLabels(slipId) {
  const slip = allSlips.find(x => x.id === slipId);
  if (!slip || slip.type !== "in") return showToast("入荷伝票を開いてください");
  try {
    const requests = (slip.items || []).map((item, index) => {
      const input = slip.status !== "done" && openSlipId === slipId
        ? document.querySelector(`.slip-check-qty[data-idx="${index}"]`) : null;
      const value = slip.status === "done" ? item.checkedQty : input ? input.value : item.checkedQty ?? item.plannedQty;
      return { id: item.productId, name: item.productName, qty: inventoryQuantity(value, (item.productName || "商品") + "の入荷数") };
    }).filter(item => item.qty > 0);
    if (!requests.length) return showToast("印刷する入荷シールはありません");
    return renderProductLabels(requests);
  } catch (err) { barcodeError(err); }
}
// 検品用は商品用EAN-13とは別の伝票・商品・連番付きQRを維持する。

function printSlipPickLabels(slipId) {
  if(allSlips.find(x=>x.id===slipId)?.type==="out")return printOutgoingInspectionLabels(slipId).catch(e=>showToast(e.message||"検品シールを作成できませんでした"));
  const s = allSlips.find(x => x.id === slipId);
  if (!s) return;
  const grid = document.getElementById("qrBulkGrid");
  grid.className = "brother-label-list";
  grid.replaceChildren();
  const issueDate = s.createdAt?.toDate ? formatDateOnly(s.createdAt.toDate()) : "";
  const shipTo = s.shipTo || s.partner || "";
  let total = 0;
  (s.items || []).forEach((item, itemIndex) => {
    const qty = Number(item.plannedQty);
    if (!item.productId || !Number.isInteger(qty) || qty <= 0) return;
    const price = Number(item.unitPrice || 0);
    for (let i = 1; i <= qty; i++) {
      const cell = document.createElement("div");
      cell.className = "brother-pick-label";
      cell.innerHTML = `<div class="brother-pick-qr"></div><div class="brother-pick-info">
        <div class="brother-pick-name">${escapeHtml(item.productName || "")}</div>
        <div>伝票 ${escapeHtml((s.slipNumber || "") + (s.destinationCode ? " ／ 出荷先コード " + s.destinationCode : ""))}${qty > 1 ? `　${i}/${qty}` : ""}</div>
        <div class="brother-pick-price">¥${price.toLocaleString()}</div>
        <div class="brother-pick-meta">${escapeHtml(shipTo)}${issueDate ? ` / ${escapeHtml(issueDate)}` : ""}</div>
      </div>`;
      grid.appendChild(cell);
      new QRCode(cell.querySelector(".brother-pick-qr"), { text: buildInspectionUrl(s.id, item.productId, itemIndex, i), width: 240, height: 240, correctLevel: QRCode.CorrectLevel.M });
      total++;
    }
  });
  finishBrotherLabels(grid, "pick", "検品シール（62×29mm）", total);
}

// ===================== Phase2: エクセル一括登録 =====================
let excelParsedRows = [];

function handleExcelFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  excelParsedRows = [];
  renderExcelPreview();
  if (typeof XLSX === "undefined") { showToast("Excel読み込み機能を読み込めませんでした。再読み込みしてください"); return; }
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const data = new Uint8Array(ev.target.result);
      const workbook = XLSX.read(data, { type: "array" });
      if(workbook.Sheets["出荷指示依頼書"])throw Error("このExcelは「伝票・検品」の出荷依頼書取込から選択してください。商品登録には使用できません");
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: false });
      if (rows.some(row => Object.keys(row).some(key => normalizeHeader(key) === normalizeHeader("開始在庫数")))) {
        showToast("開始在庫のファイルは、画面上部の「開始在庫の一括入力（Excel）」から読み込んでください");
        return;
      }
      excelParsedRows = rows.map(mapExcelRow).filter(isValidExcelRow);
      renderExcelPreview();
    } catch (err) {
      console.error(err);
      showToast("ファイルの読み込みに失敗しました");
    }
  };
  reader.readAsArrayBuffer(file);
}

// 分類名の表記ゆれを、アプリで使う分類名に寄せる（該当なしは「その他」に）
const CATEGORY_ALIASES = {
  "非常用品": "非常用品",
  "光ミュージアム前売り券": "その他",
  "レジ袋": "その他"
};

function normalizeHeader(k) {
  return String(k).normalize("NFKC").replace(/[\s　]/g, "").toLowerCase();
}

function mapExcelRow(row) {
  // 列名の表記ゆれを吸収（商品ｺｰﾄﾞ/商品コード/コード/品番、商品名/名称、種別/分類、売上単価/売価/単価 など）
  const get = (keys) => {
    const columns = Object.keys(row);
    for (const key of keys) {
      const found = columns.find(k => normalizeHeader(k) === normalizeHeader(key));
      if (found) return row[found];
    }
    for (const key of keys) {
      const found = columns.find(k => normalizeHeader(k).includes(normalizeHeader(key)));
      if (found) return row[found];
    }
    return "";
  };
  const number = value => Number(String(value ?? "").normalize("NFKC").replace(/[¥￥,\s]/g, "")) || 0;

  let code = String(get(["商品コード", "コード", "品番", "code"]) || "").trim();
  if (code === "-" || code === "―" || code === "ー") code = "";

  let rawCategory = String(get(["分類", "カテゴリ", "種別", "category"]) || "").trim();
  let category = rawCategory;
  let note = String(get(["備考", "note"]) || "").trim();
  if (!rawCategory) {
    category = "その他";
  } else if (CATEGORY_ALIASES[rawCategory]) {
    category = CATEGORY_ALIASES[rawCategory];
    // エイリアスで丸めた場合、元の分類名が消えないよう備考に残す
    if (category !== rawCategory) {
      note = note ? `${note}（元の分類：${rawCategory}）` : `元の分類：${rawCategory}`;
    }
  }

  return {
    code,
    name: String(get(["商品名", "名称", "品名", "name"]) || "").trim(),
    supplier: String(get(["仕入れ先", "仕入先", "仕入れ元", "仕入元", "supplier"]) || "").trim(),
    lot: String(get(["ロット", "ロット番号", "lot"]) || "").trim(),
    category,
    unit: String(get(["単位", "unit"]) || "個").trim(),
    price: number(get(["売上単価", "売価", "単価", "価格", "price"])),
    minStock: get(["在庫僅少ライン", "僅少ライン", "minStock"]) === "" ? 3 : number(get(["在庫僅少ライン", "僅少ライン", "minStock"])),
    stock: number(get(["現在庫数", "在庫数", "stock"])),
    note
  };
}

function isValidExcelRow(r) {
  if (!r.name) return false;
  // ヘッダー行がデータとして紛れ込んでいる場合（表を複数貼り付けた際など）を除外
  if (r.name === "商品名") return false;
  if (normalizeHeader(r.code || "").includes("商品コード")) return false;
  return true;
}

function renderExcelPreview() {
  const wrap = document.getElementById("excelPreviewWrap");
  const tbody = document.getElementById("excelPreviewBody");
  tbody.innerHTML = "";
  if (excelParsedRows.length === 0) {
    wrap.style.display = "none";
    return;
  }
  excelParsedRows.slice(0, 500).forEach(r => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(r.name)}</td>
      <td>${escapeHtml(r.code)}</td>
      <td>${escapeHtml(r.supplier)}</td>
      <td>¥${r.price.toLocaleString()}</td>
      <td>${escapeHtml(r.lot)}</td>
      <td>${escapeHtml(r.category)}</td>
      <td>${escapeHtml(r.note)}</td>
      <td>${r.stock}</td>
    `;
    tbody.appendChild(tr);
  });
  labelTableCells(tbody);
  document.getElementById("excelPreviewCount").textContent = `${excelParsedRows.length}件を読み込みました`;
  wrap.style.display = "block";
}

function handleExcelImport() {
  if (!inventoryWritesAllowed()) return;
  if (excelParsedRows.length === 0) {
    showToast("先にエクセル/CSVファイルを選択してください");
    return;
  }
  const btn = document.getElementById("excelImportBtn");
  btn.disabled = true;
  btn.textContent = "登録中...";

  // Firestoreのバッチ書き込みは1回500件まで
  const chunks = [];
  for (let i = 0; i < excelParsedRows.length; i += 400) {
    chunks.push(excelParsedRows.slice(i, i + 400));
  }

  const runChunk = (idx) => {
    if (idx >= chunks.length) {
      showToast(`${excelParsedRows.length}件の商品を登録しました`);
      excelParsedRows = [];
      document.getElementById("excelFileInput").value = "";
      renderExcelPreview();
      btn.disabled = false;
      btn.textContent = "この内容で一括登録する";
      switchTab("list");
      return;
    }
    const batch = db.batch();
    chunks[idx].forEach(r => {
      const ref = db.collection(COLLECTION).doc();
      batch.set(ref, {
        name: r.name,
        code: r.code,
        supplier: r.supplier || "",
        lot: r.lot || "",
        category: categoryLabel(r.category) || CATEGORIES[0],
        unit: r.unit || "個",
        price: r.price || 0,
        currentStock: r.stock || 0, ...inventoryStockAudit(0,r.stock||0),
        minStock: r.minStock ?? 3,
        note: r.note || "",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    batch.commit().then(() => runChunk(idx + 1)).catch(err => {
      console.error(err);
      showToast("登録中にエラーが発生しました");
      btn.disabled = false;
      btn.textContent = "この内容で一括登録する";
    });
  };
  runChunk(0);
}

// ===================== Phase2: 伝票（出荷/入荷）・検品 =====================
function subscribeSlips() {
  db.collection(SLIPS_COLLECTION).orderBy("createdAt", "desc").onSnapshot(snapshot => {
    allSlips = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    rebuildSlipBarcodeIndex();
    renderManualCodeLists();
    phoneRefreshAvailability();
    [...slipSelected].forEach(id => { if (!allSlips.some(s => s.id === id)) slipSelected.delete(id); });
    if (document.getElementById("tabSlips").style.display !== "none") {
      if(document.getElementById("slipDetailOverlay").classList.contains("show"))slipListDeferred=true;else renderSlipList(getActiveSlipFilter());
    }
    if(openSlipId)syncInspectionCounts();
    handlePendingHash();
  }, err => console.error(err));
}

function getActiveSlipFilter() {
  const active = document.querySelector(".slip-filter-btn.active");
  return active ? active.dataset.filter : "all";
}

function renderSlipList(filter) {
  const listEl = document.getElementById("slipList");
  const emptyEl = document.getElementById("slipEmptyState");
  let items = allSlips;
  if (filter === "out") items = items.filter(s => s.type === "out");
  if (filter === "in") items = items.filter(s => s.type === "in");
  if (filter === "draft") items = items.filter(s => s.status !== "done");
  if (filter === "done") items = items.filter(s => s.status === "done");

  listEl.innerHTML = "";
  emptyEl.style.display = items.length === 0 ? "block" : "none";

  items.forEach(s => {
    const row = document.createElement("div");
    row.className = "slip-row";
    const dt = s.createdAt && s.createdAt.toDate ? formatDateTime(s.createdAt.toDate()) : "―";
    const typeLabel = s.type === "in" ? "入荷" : "出荷";
    const statusLabel = s.type==="out"?(s.status==="done"?"出荷完了":"未確定"):(s.status === "done" ? "検品完了" : "未検品");
    row.innerHTML = `
      <input type="checkbox" class="slip-check-select" data-id="${s.id}" ${slipSelected.has(s.id) ? "checked" : ""} aria-label="伝票を選択" style="width:20px;flex-shrink:0;">
      <div class="slip-main">
        <div class="slip-top">
          <span class="history-type ${s.type === "in" ? "in" : "out"}">${typeLabel}</span>
          <span class="slip-number">${escapeHtml((s.slipNumber || "") + (s.destinationCode ? " ／ 出荷先コード " + s.destinationCode : ""))}</span>
          <span class="slip-status ${s.status === "done" ? "done" : ""}">${statusLabel}</span>
        </div>
        <div class="history-meta">${escapeHtml(s.partner || "取扱先未設定")}　/　${dt}　/　品目数：${(s.items || []).length}</div>
      </div>
    `;
    row.addEventListener("click", e => { if (!e.target.closest(".slip-check-select")) openSlipDetailModal(s.id); });
    listEl.appendChild(row);
  });
  listEl.querySelectorAll(".slip-check-select").forEach(box => box.addEventListener("change", () => {
    if (box.checked) slipSelected.add(box.dataset.id); else slipSelected.delete(box.dataset.id);
    updateSelectionButtons();
  }));
  updateSelectionButtons();
}

// ---- 伝票の新規作成 ----
function openSlipCreateModal(type) {
  resetSlipEditMode();
  document.getElementById("slipDeliveryDate").value="";document.getElementById("slipDeliveryTime").value="";
  currentSlipItems = [];
  document.getElementById("slipCreateType").value = type;
  document.getElementById("slipCreateTitle").textContent = type === "in" ? "入荷伝票を作成" : "出荷伝票を作成";
  const badge = document.getElementById("slipCreateTypeBadge");
  badge.textContent = type === "in" ? "入荷伝票" : "出荷伝票";
  badge.className = "slip-type-badge " + type;
  document.getElementById("slipPartnerLabel").textContent = type === "in" ? "仕入先（任意）" : "取扱先（任意）";
  document.getElementById("slipShipToLabel").textContent = type === "in" ? "入荷元（任意）" : "出荷先（任意）";
  document.getElementById("slipPartner").value = "";
  document.getElementById("slipPartnerAddress").value = "";
  document.getElementById("slipPartnerTel").value = "";
  document.getElementById("slipShipTo").value = "";
  document.getElementById("slipPostingDate").value = todayDateInputValue();
  document.getElementById("slipTransactionType").value = "";
  document.getElementById("slipWarehouse").value = "";
  document.getElementById("slipOrderNo").value = "";
  document.getElementById("slipMemo").value = "";
  for(const id of ["slipSourceNumber","slipHandlingCode","slipTransactionName"])document.getElementById(id).value="";
  document.getElementById("slipItemCodeInput").value = "";
  document.getElementById("slipItemCodeError").textContent = "";
  const productSelect = document.getElementById("slipItemProduct");
  productSelect.innerHTML = `<option value="">商品を選択...</option>` +
    allProducts.map(p => `<option value="${p.id}">${escapeHtml(p.name)}${p.code ? "（" + escapeHtml(p.code) + "）" : ""}</option>`).join("");
  document.getElementById("slipItemQty").value = 1;
  document.getElementById("slipItemPrice").value = "";
  document.getElementById("slipItemRemark").value = "";
  clearSelectedProductCard();
  updateSlipItemAmountPreview();
  renderSlipItemsEditor();
  prepareDestinationForm(type);
  document.getElementById("slipCreateOverlay").classList.add("show");
  setTimeout(() => document.getElementById("slipItemCodeInput").focus(), 50);
}

function closeSlipCreateModal() {
  clearTimeout(destinationLookupTimer);destinationLookupGeneration++;
  document.getElementById("slipCreateOverlay").classList.remove("show");
}

function showSelectedProductCard(p) {
  const card = document.getElementById("slipItemSelectedCard");
  if (!p) { clearSelectedProductCard(); return; }
  document.getElementById("slipSelectedName").textContent = p.name || "";
  document.getElementById("slipSelectedMeta").textContent =
    `${p.code ? "コード：" + p.code + "　/　" : ""}現在庫：${p.currentStock ?? 0}${p.unit || ""}${p.price ? "　/　売価：¥" + Number(p.price).toLocaleString() : ""}`;
  card.style.display = "block";
  document.getElementById("slipItemPrice").value = p.price != null ? p.price : "";
  updateSlipItemAmountPreview();
}

function clearSelectedProductCard() {
  document.getElementById("slipItemSelectedCard").style.display = "none";
  updateSlipItemAmountPreview();
}

function updateSlipItemAmountPreview() {
  const qty = Number(document.getElementById("slipItemQty").value) || 0;
  const price = Number(document.getElementById("slipItemPrice").value) || 0;
  const preview = document.getElementById("slipItemAmountPreview");
  preview.textContent = (qty && price) ? `金額：¥${(qty * price).toLocaleString()}` : "";
}

function handleSlipItemProductChange() {
  const id = document.getElementById("slipItemProduct").value;
  const p = allProducts.find(x => x.id === id);
  document.getElementById("slipItemCodeError").textContent = "";
  showSelectedProductCard(p);
}

function handleSlipItemCodeLookup() {
  const input = document.getElementById("slipItemCodeInput");
  const code = input.value.trim();
  const errorEl = document.getElementById("slipItemCodeError");
  errorEl.textContent = "";
  if (!code) return;

  const matches=allProducts.filter(x=>String(x.code||"").normalize("NFKC").trim().toLowerCase()===code.normalize("NFKC").toLowerCase());
  if(matches.length>1){errorEl.textContent="同じコードの色違いがあります。商品名から選ぶ欄で色・商品を選択してください";document.getElementById("slipItemProduct").value="";clearSelectedProductCard();document.getElementById("slipItemProduct").closest("details").open=true;document.getElementById("slipItemProduct").focus();return;}
  const p=matches[0];
  if (!p) {
    errorEl.textContent = `商品コード「${code}」に該当する商品が見つかりません`;
    clearSelectedProductCard();
    document.getElementById("slipItemProduct").value = "";
    return;
  }
  document.getElementById("slipItemProduct").value = p.id;
  showSelectedProductCard(p);
  document.getElementById("slipItemQty").focus();
  document.getElementById("slipItemQty").select();
}

function handleSlipItemAdd() {
  const productId = document.getElementById("slipItemProduct").value;
  const qty = Number(document.getElementById("slipItemQty").value);
  const unitPrice = Number(document.getElementById("slipItemPrice").value) || 0;
  const remark = document.getElementById("slipItemRemark").value.trim();
  const p = allProducts.find(x => x.id === productId);
  if (!p) { showToast("商品コードを入力するか、商品名から選択してください"); return; }
  if (!qty || qty <= 0) { showToast("数量は1以上を入力してください"); return; }

  const existing = currentSlipItems.find(i => i.productId === productId);
  if (existing) {
    existing.plannedQty += qty;
    existing.unitPrice = unitPrice || existing.unitPrice;
    if (remark) existing.remark = remark;
  } else {
    currentSlipItems.push({
      productId, productName: p.name, code: p.code || "", unit: p.unit || "",
      plannedQty: qty, checkedQty: 0, checked: false, unitPrice, remark
    });
  }
  showToast(`${p.name} を追加しました`);
  // 次の品目をすぐ入力できるようリセットしてコード欄にフォーカスを戻す
  document.getElementById("slipItemQty").value = 1;
  document.getElementById("slipItemPrice").value = "";
  document.getElementById("slipItemRemark").value = "";
  document.getElementById("slipItemCodeInput").value = "";
  document.getElementById("slipItemProduct").value = "";
  clearSelectedProductCard();
  updateSlipItemAmountPreview();
  renderSlipItemsEditor();
  document.getElementById("slipItemCodeInput").focus();
}

function renderSlipItemsEditor() {
  const wrap = document.getElementById("slipItemsEditor");
  wrap.innerHTML = "";
  if (currentSlipItems.length === 0) {
    wrap.innerHTML = `<p style="font-size:12px;color:#8a8272;">まだ品目がありません</p>`;
    return;
  }
  currentSlipItems.forEach((item, idx) => {
    const row = document.createElement("div");
    row.className = "slip-item-row";
    const amount = (item.unitPrice || 0) * item.plannedQty;
    row.innerHTML = `
      <div style="flex:1;">
        <div class="slip-item-name">${escapeHtml(item.productName)}${item.code ? "（" + escapeHtml(item.code) + "）" : ""}</div>
        <div class="slip-item-price">数量：${item.plannedQty}${escapeHtml(item.unit)}　単価：¥${Number(item.unitPrice || 0).toLocaleString()}　金額：¥${amount.toLocaleString()}</div>
        ${item.remark ? `<div class="slip-item-remark">摘要：${escapeHtml(item.remark)}</div>` : ""}
      </div>
      <button type="button" class="slip-item-remove" data-idx="${idx}">×</button>
    `;
    appendSlipEditControls(row,item);wrap.appendChild(row);
  });
  wrap.querySelectorAll(".slip-item-remove").forEach(btn => {
    btn.addEventListener("click", () => {
      currentSlipItems.splice(Number(btn.dataset.idx), 1);
      renderSlipItemsEditor();
    });
  });
}

function generateSlipNumber(type) {
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  const dateStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const prefix = type === "in" ? "NYU" : "SYK";
  const rand = String(Math.floor(Math.random() * 900) + 100);
  return `${prefix}-${dateStr}-${rand}`;
}

async function handleSlipCreateSave() {
  if(slipEditingId)return saveSlipEdit();
  if (!inventoryWritesAllowed()) return;
  if (!currentSlipItems.length) return showToast("商品を追加してください");
  const type = document.getElementById("slipCreateType").value;
  if (!["in","out"].includes(type)) return showToast("伝票区分を確認してください");
  clearTimeout(destinationLookupTimer); destinationLookupGeneration++;
  const fields = destinationForm();
  let code = "";
  try {
    if (type === "out") code = normalizeDestinationCode(document.getElementById("slipDestinationCode").value);
    const items = currentSlipItems.map(item => {
      const qty = inventoryQuantity(item.plannedQty,"数量");
      if(qty < 1) throw Error("数量は1以上で入力してください");
      return { ...item };
    });
    const btn = document.getElementById("slipCreateSaveBtn");
    if (btn.disabled) return;
    btn.disabled = true;
    const slip = {
      type, slipNumber:generateSlipNumber(type), ...fields,
      postingDate:document.getElementById("slipPostingDate").value,
      transactionType:document.getElementById("slipTransactionType").value.trim(),
      transactionTypeName:document.getElementById("slipTransactionName").value.trim(),
      sourceSlipNumber:document.getElementById("slipSourceNumber").value.trim(),
      handlingCode:document.getElementById("slipHandlingCode").value.trim(),
      customerOrderNo:document.getElementById("slipOrderNo").value.trim(),
      warehouse:document.getElementById("slipWarehouse").value.trim(),
      orderNo:document.getElementById("slipOrderNo").value.trim(),
      memo:document.getElementById("slipMemo").value.trim(),
      deliveryDate:document.getElementById("slipDeliveryDate").value,deliveryTime:document.getElementById("slipDeliveryTime").value.trim(),
      status:"draft", items, staff:currentStaffName,
      createdAt:firebase.firestore.FieldValue.serverTimestamp()
    };
    try {
      await savePilotSlip(type,code,fields,slip,document.getElementById("saveDestinationMaster").checked,
        matchedDestinationCode === code ? matchedDestinationRevision : null);
      showToast("伝票を作成しました");closeSlipCreateModal();
    } catch(err) {console.error(err);showToast(err.message || "保存できませんでした。追加ルールと通信状態を確認してください");}
    finally {btn.disabled=false;}
  } catch(err) {showToast(err.message);}
}

// ---- 伝票の詳細・検品・印刷 ----
function openSlipDetailModal(id) {
  const s = allSlips.find(x => x.id === id);
  if (!s) return;
  openSlipId = id;
  pendingSlipScanCode = null;
  inspectedLabelTokens.clear();
  const scannerBox=document.getElementById("slipVerifyScannerBox");if(scannerBox)scannerBox.hidden=false;
  const typeLabel = s.type === "in" ? "入荷伝票" : "出荷伝票";
  document.getElementById("slipDetailTitle").textContent = typeLabel;
  document.getElementById("slipDetailNumber").textContent = (s.sourceSlipNumber || s.slipNumber || "") + (s.destinationCode ? " ／ 出荷先コード " + s.destinationCode : "");
  document.getElementById("slipDetailPartner").textContent = invoiceHandlingText(s) || "取扱先未設定";
  document.getElementById("slipDetailPartnerAddress").textContent = s.partnerAddress || "";
  document.getElementById("slipDetailPartnerTel").textContent = s.partnerTel || "";
  document.getElementById("slipDetailShipToLabel").textContent = s.type === "in" ? "入荷元" : "出荷先";
  document.getElementById("slipDetailShipTo").textContent = s.shipTo || s.partner || "";
  document.getElementById("slipDetailIssueDate").textContent = s.createdAt && s.createdAt.toDate ? formatDateOnly(s.createdAt.toDate()) : "";
  document.getElementById("slipDetailDeliveryDate").textContent = s.deliveryDate || "指定なし";
  document.getElementById("slipDetailDeliveryTime").textContent = s.deliveryTime || "指定なし";
  document.getElementById("slipDetailPostingDate").textContent = formatPostingDate(s.postingDate);
  document.getElementById("slipDetailTransactionType").textContent = invoiceTradeText(s);
  document.getElementById("slipDetailWarehouse").textContent = s.warehouse || "";
  document.getElementById("slipDetailOrderNo").textContent = invoiceOrderNumber(s);
  document.getElementById("slipDetailStaff").textContent = s.staff ? `作成：${s.staff}` : "";
  document.getElementById("slipDetailMemo").textContent = s.memo || "";

  const qrBox = document.getElementById("slipQrBox");
  qrBox.innerHTML = "";
  renderSlipQr(qrBox, id);
  const qrLabel = document.createElement("div");
  qrLabel.style.cssText = "font-size:clamp(9px,2.4vw,10.5px);color:#8a8272;margin-top:2px;";
  qrLabel.textContent = s.slipNumber || "";
  qrBox.appendChild(qrLabel);
  document.getElementById("slipDetailEditBtn").hidden=!slipCanEdit(s);

  const tbody = document.getElementById("slipDetailBody");
  tbody.innerHTML = "";
  const isDone = s.status === "done";
  let totalAmount = 0;
  (s.items || []).forEach((item, idx) => {
    const unitPrice = Number(item.unitPrice || 0);
    const amount = unitPrice * item.plannedQty;
    totalAmount += amount;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(item.code || "")}</td>
      <td>${escapeHtml(item.productName)}${s.type==="out"?`<br><small>${shippingRequiresInspection(item)?"JAN検品対象":"JAN検品不要"}</small>`:""}</td>
      <td>¥${unitPrice.toLocaleString()}</td>
      <td>${item.plannedQty}${escapeHtml(item.unit || "")}</td>
      <td>¥${amount.toLocaleString()}</td>
      <td>${escapeHtml(item.remark || "")}</td>
      <td class="no-print">
        <input type="number" class="slip-check-qty" data-idx="${idx}" min="0" value="${item.checkedQty ?? item.plannedQty}" ${isDone ? "disabled" : ""}>
      </td>
      <td class="no-print">
        <input type="checkbox" class="slip-check-box" data-idx="${idx}" ${item.checked ? "checked" : ""} ${isDone ? "disabled" : ""}>
      </td>
    `;
    tbody.appendChild(tr);
  });
  labelTableCells(tbody);
  document.getElementById("slipDetailTotal").textContent = `¥${totalAmount.toLocaleString()}`;

  document.getElementById("slipDetailCompleteBtn").style.display = isDone ? "none" : "block";
  document.getElementById("slipDetailDoneNote").style.display = isDone ? "block" : "none";
  document.getElementById("slipDetailDoneNote").textContent=s.type==="out"?"この伝票は出荷完了済みです（在庫反映済み）":"この伝票は検品完了済みです（在庫反映済み）";

  const labelWrap = document.getElementById("slipReceivingLabelWrap");
  labelWrap.style.display = s.type === "in" ? "block" : "none";
  document.getElementById("slipPickLabelWrap").style.display = "flex";

  document.getElementById("slipInspectionCompleteNotice").hidden=true;
  document.getElementById("slipDetailOverlay").classList.add("show");
  document.getElementById("slipDetailPrintArea").scrollTop=0;
  document.getElementById("slipBluetoothModeBtn").disabled = isDone;
  document.getElementById("slipScanFocusBtn").disabled = isDone;
  setSlipScannerMode(!isDone);
  document.getElementById("slipDetailPrintCheckBtn").textContent=s.type==="out"?"📋 出荷指示書・検品JAN":"🔍 検品表";
  document.getElementById("slipDetailScanBtn").disabled=s.type==="out" || isDone;
  document.getElementById("slipItemScannerInput").placeholder=s.type==="out"?"現品の商品JAN → 指示書の検品JAN":"現品QR → 検品シールQR";
  const policy=document.getElementById("shippingSlipPolicy");if(policy)policy.hidden=s.type!=="out";
  if(s.type==="out")syncInspectionCounts();
}

function closeSlipDetailModal() {
  setSlipScannerMode(false);
  openSlipId = null;
  flushDeferredSlipList();
  pendingSlipScanCode = null;
  document.getElementById("slipDetailOverlay").classList.remove("show");
}

function setSlipScannerMode(active) {
  slipScannerActive = !!active && !!openSlipId && allSlips.find(s => s.id === openSlipId)?.status !== "done";
  pendingSlipScanCode = null;
  clearTimeout(slipScannerIdleTimer);
  const input = document.getElementById("slipItemScannerInput");
  input.value = "";
  input.disabled = !slipScannerActive;
  document.getElementById("slipBluetoothModeBtn").textContent = slipScannerActive ? "Bluetooth検品を一時停止" : "Bluetooth検品を開始";
  const status = document.getElementById("slipScanStatus");
  status.className = slipScannerActive ? "scan-ready" : "";
  status.textContent = slipScannerActive
    ? (allSlips.find(s=>s.id===openSlipId)?.type==="out" ? "出荷指示書を発行後、現品の商品JAN → 指示書の検品JANを読み取ってください（2回で1個確認・自動保存）。" : "スキャナーで現品QR、検品シールQRの順に読み取ってください（同じ商品で1件確認）。")
    : "Bluetooth検品を開始すると読み取りを受け付けます。";
  if (slipScannerActive) setTimeout(() => {
    if (slipScannerActive && document.getElementById("slipDetailOverlay").classList.contains("show")) input.focus();
  }, 50);
}

// ---- 伝票の印刷（ピック表／検品表／納品書） ----
function companyLetterheadHtml() {
  return `
    <div class="slip-formal-companybox">
      <div>住所　東京都府中市八幡町1-4-3</div>
      <div>電話　042(334)1660番(代)</div>
      <div>FAX　042(334)1665番</div>
      <div class="slip-formal-companyname">株式会社　弘文社</div>
    </div>
  `;
}

async function printSlipSheet(mode) {
  if(mode==="check" && allSlips.find(x=>x.id===openSlipId)?.type==="out" && (allSlips.find(x=>x.id===openSlipId)?.status==="draft" || [1,2].includes(allSlips.find(x=>x.id===openSlipId)?.inspectionVersion))) {
    return printOutgoingInspectionSheet(openSlipId).catch(e=>showToast(e.message||"出荷指示書を作成できませんでした"));
  }
  const id=openSlipId;let s;try{s=await ensureSlipBarcode(id);}catch(e){showToast(e.message);return;}if(openSlipId!==id)return;
  clearInspectionPaperSize();
  const sheet = document.getElementById("slipPrintSheet");
  delete sheet.dataset.inspection;
  if (mode === "check") sheet.innerHTML = buildCheckSheetHtml(s);
  else sheet.innerHTML = buildDeliverySheetHtml(s);

  const qrHost = document.getElementById("printSheetQr");
  if (qrHost) {
    renderSlipQr(qrHost, s.id);

  }
  document.body.classList.add("slip-print");
  document.body.classList.remove("label-print", "work-print");
  setTimeout(() => window.print(), 30);
}

function buildCheckSheetHtml(s) {
  const typeLabel=s.type==='in'?'入荷':'出荷',shipToLabel=s.type==='in'?'入荷元':'出荷先';
  const issueDate=s.createdAt&&s.createdAt.toDate?formatDateOnly(s.createdAt.toDate()):'';
  const number=s.sourceSlipNumber||s.slipNumber||'';
  const rows=(s.items||[]).map(item=>`<tr><td>${escapeHtml(item.code||'')}</td><td>${escapeHtml(item.productName)}</td><td>¥${Number(item.unitPrice||0).toLocaleString()}</td><td>${item.plannedQty}${escapeHtml(item.unit||'')}</td><td>${s.type==='out'?(shippingRequiresInspection(item)?'JAN検品':'JAN検品不要'):'<span class="fill-blank"></span>'}</td></tr>`).join('');
  return `<div class="slip-formal-header"><h2 style="margin:0;">検品表（${typeLabel}）</h2><div class="slip-formal-header-qr"><div id="printSheetQr"></div><span class="slip-formal-header-qr-label">${escapeHtml(number)}</span></div>${companyLetterheadHtml()}</div>
    <table class="slip-formal-table invoice-instruction-meta">
      <tr><th>${shipToLabel}</th><td colspan="3">${escapeHtml(invoiceShipText(s))}</td><th>計上日</th><td>${escapeHtml(s.postingDate||issueDate)}</td></tr>
      <tr><th>${s.type==='in'?'仕入先':'取扱先'}</th><td colspan="3">${escapeHtml(invoiceHandlingText(s))}</td><th>伝票番号</th><td>${escapeHtml(number)}</td></tr>
      <tr><th>取引区分</th><td>${escapeHtml(invoiceTradeText(s))}</td><th>倉庫</th><td>${escapeHtml(s.warehouse||'')}</td><th>受注番号</th><td>${escapeHtml(invoiceOrderNumber(s))}</td></tr>
      <tr><th>管理番号</th><td colspan="5">${escapeHtml(number)}</td></tr>
      ${s.sourceImport?.format==='S1-v1'?`<tr><th>依頼番号</th><td colspan="5">${escapeHtml(s.sourceImport.reference||'')}</td></tr>`:''}
    </table>
    <p class="instruction-delivery">配達指定日：${escapeHtml(s.deliveryDate||'指定なし')}　／　指定時間：${escapeHtml(s.deliveryTime||'指定なし')}</p>
    <table class="slip-detail-table"><thead><tr><th>商品コード</th><th>商品名</th><th>単価</th><th>数量（予定）</th><th>照合チェック</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function buildDeliverySheetHtml(s) {
  const typeLabel = s.type === "in" ? "入荷伝票" : "出荷伝票";
  const shipToLabel = s.type === "in" ? "入荷元" : "出荷先";
  const issueDate = s.createdAt && s.createdAt.toDate ? formatDateOnly(s.createdAt.toDate()) : "";
  let total = 0;
  const rows = (s.items || []).map(item => {
    const unitPrice = Number(item.unitPrice || 0);
    const amount = unitPrice * item.plannedQty;
    total += amount;
    return `
      <tr>
        <td>${escapeHtml(item.code || "")}</td>
        <td>${escapeHtml(item.productName)}</td>
        <td>¥${unitPrice.toLocaleString()}</td>
        <td>${item.plannedQty}${escapeHtml(item.unit || "")}</td>
        <td>¥${amount.toLocaleString()}</td>
        <td>${escapeHtml(item.remark || "")}</td>
      </tr>
    `;
  }).join("");
  return `
    <div class="slip-formal-header">
      <h2 style="margin:0;">${typeLabel}</h2>
      <div class="slip-formal-header-qr">
        <div id="printSheetQr"></div>
        <span class="slip-formal-header-qr-label">${escapeHtml((s.sourceSlipNumber || s.slipNumber || "") + (s.destinationCode ? " ／ 出荷先コード " + s.destinationCode : ""))}</span>
      </div>
      ${companyLetterheadHtml()}
    </div>
    <table class="slip-formal-table">
      <tr><th>配達指定日</th><td>${escapeHtml(s.deliveryDate || "指定なし")}</td><th>指定時間</th><td>${escapeHtml(s.deliveryTime || "指定なし")}</td></tr>
      <tr>
        <th>発行日</th><td>${issueDate}</td>
        <th>計上日</th><td>${formatPostingDate(s.postingDate)}</td>
      </tr>
      <tr>
        <th>伝票番号</th><td>${escapeHtml((s.sourceSlipNumber || s.slipNumber || "") + (s.destinationCode ? " ／ 出荷先コード " + s.destinationCode : ""))}</td>
        <th>${shipToLabel}</th><td>${escapeHtml(s.shipTo || s.partner || "")}</td>
      </tr>
      <tr>
        <th>取扱先</th>
        <td colspan="3">
          名称：${escapeHtml(invoiceHandlingText(s))}　
          住所：${escapeHtml(s.partnerAddress || "")}　
          TEL：${escapeHtml(s.partnerTel || "")}
        </td>
      </tr>
      <tr>
        <th>取引区分</th><td>${escapeHtml(invoiceTradeText(s))}</td>
        <th>倉庫</th><td>${escapeHtml(s.warehouse || "")}</td>
      </tr>
      <tr>
        <th>受注№</th><td colspan="3">${escapeHtml(invoiceOrderNumber(s))}</td>
      </tr>
    </table>
    <table class="slip-detail-table">
      <thead><tr><th>商品コード</th><th>商品名</th><th>単価</th><th>数量</th><th>金額</th><th>摘要</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr>
          <td colspan="4" style="text-align:right;font-weight:700;">合計金額</td>
          <td colspan="2" style="font-weight:700;">¥${total.toLocaleString()}</td>
        </tr>
      </tfoot>
    </table>
    <p style="font-size:13px;margin-top:12px;">備考：${escapeHtml(s.memo || "")}</p>
  `;
}

// ===================== Phase4: 在庫僅少の自動通知 =====================
// 「発注が必要な商品」＝在庫僅少ライン以下 かつ 未発注/発注済みの発注にまだ含まれていない商品
function getOpenOrderProductIds() {
  const ids = new Set();
  allOrders.forEach(o => {
    if (["draft", "ordered", "part_received"].includes(o.status)) {
      (o.items || []).forEach(item => {if(o.status==="draft"||Number(item.qty)>Number(item.receivedQty||0))ids.add(item.productId);});
    }
  });
  return ids;
}

function getLowStockNeedingOrder() {
  const openIds = getOpenOrderProductIds();
  return allProducts.filter(p => Number(p.currentStock) <= Number(p.minStock) && !openIds.has(p.id));
}

function checkLowStockAutoNotify() {
  const current = getLowStockNeedingOrder();
  const currentIds = new Set(current.map(p => p.id));
  updateOrdersTabBadge(currentIds.size);

  if (previousLowStockIds === null) {
    // 初回のみ：既にある分もまとめて1回お知らせする
    if (currentIds.size > 0) {
      showToast(`⚠️ 在庫僅少で発注が必要な商品が${currentIds.size}件あります`);
    }
  } else {
    const newlyLow = current.filter(p => !previousLowStockIds.has(p.id));
    if (newlyLow.length > 0) {
      const names = newlyLow.slice(0, 3).map(p => p.name).join("、");
      showToast(`⚠️ 在庫僅少：${names}${newlyLow.length > 3 ? ` 他${newlyLow.length - 3}件` : ""}`);
      if (browserNotifyEnabled && typeof Notification !== "undefined") {
        try {
          new Notification("在庫僅少のお知らせ", {
            body: `${names}${newlyLow.length > 3 ? ` 他${newlyLow.length - 3}件` : ""} が在庫僅少です。発注管理タブをご確認ください。`
          });
        } catch (e) { console.error(e); }
      }
    }
  }
  previousLowStockIds = currentIds;
}

function updateOrdersTabBadge(count) {
  const badge = document.getElementById("orderLowBadge");
  if (!badge) return;
  if (count > 0) {
    badge.textContent = count;
    badge.style.display = "inline-block";
  } else {
    badge.style.display = "none";
  }
}

function handleEnableBrowserNotify() {
  if (typeof Notification === "undefined") {
    showToast("この端末・ブラウザは通知に対応していません");
    return;
  }
  Notification.requestPermission().then(perm => {
    browserNotifyEnabled = (perm === "granted");
    updateNotifyBtnLabel();
    showToast(browserNotifyEnabled ? "ブラウザ通知を有効にしました" : "通知が許可されませんでした");
  });
}

function updateNotifyBtnLabel() {
  const btn = document.getElementById("orderNotifyBtn");
  if (!btn) return;
  btn.textContent = browserNotifyEnabled ? "🔔 ブラウザ通知：有効" : "🔕 ブラウザ通知を有効にする";
}

// ===================== Phase4: 発注が必要な商品（アラート表示） =====================
function renderLowStockAlert() {
  const box = document.getElementById("lowStockAlertBox");
  const listEl = document.getElementById("lowStockAlertList");
  const needing = getLowStockNeedingOrder();
  if (needing.length === 0) {
    box.style.display = "none";
    return;
  }
  box.style.display = "block";
  document.getElementById("lowStockAlertCount").textContent = needing.length;
  listEl.innerHTML = "";
  needing.forEach(p => {
    const row = document.createElement("div");
    row.className = "low-stock-alert-row";
    row.innerHTML = `
      <span>${escapeHtml(p.name)}（現在庫：${p.currentStock ?? 0}${escapeHtml(p.unit || "")}／僅少ライン：${p.minStock ?? 0}）</span>
    `;
    listEl.appendChild(row);
  });
}

function handleCreateOrderFromLowStock() {
  const supplier = document.getElementById("orderSupplierSelect").value;
  if (!supplier) { showToast("先に仕入れ先を選択してください"); return; }
  const needing = getLowStockNeedingOrder().filter(p => (p.supplier || "").trim() === supplier);
  if (needing.length === 0) {
    showToast("この仕入れ先に発注が必要な商品はありません");
    return;
  }
  const prefill = needing.map(p => ({
    productId: p.id,
    productName: p.name,
    code: p.code || "",
    unit: p.unit || "",
    qty: Math.max(1, (Number(p.minStock) || 0) * 2 - Number(p.currentStock || 0))
  }));
  openOrderCreateModal(prefill, supplier);
}

function refreshOrderSupplierOptions() {
  const select = document.getElementById("orderSupplierSelect");
  if (!select) return;
  const previous = select.value;
  const suppliers = [...new Set(allProducts.map(p => String(p.supplier || "").trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b,"ja"));
  select.replaceChildren(new Option("仕入れ先を選択...", ""), ...suppliers.map(name => new Option(name,name)));
  select.value = suppliers.includes(previous) ? previous : "";
}

function openSupplierOrder() {
  const supplier = document.getElementById("orderSupplierSelect").value;
  if (!supplier) { showToast("仕入れ先を選択してください。未登録の場合は商品編集で入力できます"); return; }
  openOrderCreateModal([], supplier);
}

// ===================== Phase4: 発注（購入発注）管理 =====================
function subscribeOrders() {
  incomingSources.orders="loading";
  db.collection(ORDERS_COLLECTION).orderBy("createdAt", "desc").onSnapshot(snapshot => {
    allOrders = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).filter(o=>o.kind!==PHONE_KIND&&o.type!=="phone-reception");
    incomingSources.orders="ready";refreshIncomingViews();
    if (document.getElementById("tabOrders").style.display !== "none") {
      renderLowStockAlert();
      renderOrderList(getActiveOrderFilter());
    }
    updateOrdersTabBadge(getLowStockNeedingOrder().length);
    handlePendingHash();
  }, err => {console.error(err);incomingSources.orders="error";refreshIncomingViews();});
}

function getActiveOrderFilter() {
  const active = document.querySelector(".order-filter-btn.active");
  return active ? active.dataset.filter : "all";
}

const ORDER_STATUS_LABEL = { draft: "未発注", ordered: "発注済み", part_received:"一部入荷", received: "入荷済み", cancelled: "キャンセル" };

function renderOrderList(filter) {
  const listEl = document.getElementById("orderList");
  const emptyEl = document.getElementById("orderEmptyState");
  let items = allOrders;
  if (filter && filter !== "all") items = items.filter(o => o.status === filter);
  const supplier = document.getElementById("orderSupplierSelect").value;
  if (supplier) items = items.filter(o => o.partner === supplier);

  listEl.replaceChildren();
  listEl.closest(".order-list-scroll").hidden = items.length === 0;
  emptyEl.style.display = items.length === 0 ? "block" : "none";

  items.forEach(o => {
    const row = document.createElement("tr");
    const dt = o.createdAt && o.createdAt.toDate ? formatDateTime(o.createdAt.toDate()) : "―";
    const statusClass = o.status === "received" ? "done" : (o.status === "cancelled" ? "cancelled" : "");
    row.innerHTML = `
      <td class="slip-number">${escapeHtml(o.orderNumber || "―")}</td>
      <td class="inventory-product-name">${escapeHtml(o.partner || "仕入先未設定")}</td>
      <td>${dt}</td>
      <td class="order-item-count">${(o.items || []).length}</td>
      <td><span class="slip-status ${statusClass}">${escapeHtml(ORDER_STATUS_LABEL[o.status] || o.status || "―")}</span></td>
      <td><button type="button" class="btn-secondary-inline order-open-button">詳細</button></td>
    `;
    row.querySelector(".order-open-button").setAttribute("aria-label", (o.orderNumber || "発注") + "の詳細を開く");
    row.addEventListener("click", () => openOrderDetailModal(o.id));
    listEl.appendChild(row);
  });
}

// ---- 発注の新規作成 ----
function openOrderCreateModal(prefillItems, supplier) {
  currentOrderItems = Array.isArray(prefillItems) ? prefillItems.map(i => ({ ...i })) : [];
  document.getElementById("orderPartner").value = supplier || "";
  document.getElementById("orderMemo").value = "";
  document.getElementById("orderExpectedDate").value = "";
  document.getElementById("orderItemCodeInput").value = "";
  document.getElementById("orderItemCodeError").textContent = "";
  const productSelect = document.getElementById("orderItemProduct");
  productSelect.innerHTML = `<option value="">商品を選択...</option>` +
    allProducts.filter(p => (p.supplier || "").trim() === supplier).map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${p.code ? "（" + escapeHtml(p.code) + "）" : ""}</option>`).join("");
  renderSupplierOrderPicker(supplier);
  document.getElementById("orderItemQty").value = 1;
  clearOrderSelectedProductCard();
  renderOrderItemsEditor();
  document.getElementById("orderCreateOverlay").classList.add("show");
  setTimeout(() => document.getElementById("orderItemCodeInput").focus(), 50);
}

function renderSupplierOrderPicker(supplier) {
  const wrap = document.getElementById("orderSupplierPicker");
  const products = allProducts.filter(p => (p.supplier || "").trim() === supplier);
  wrap.innerHTML = products.length ? products.map(p => `
    <div class="supplier-picker-row">
      <div><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.code || "コードなし")} ／ ${escapeHtml(p.lot || "ロットなし")}</small></div>
      <div class="supplier-stock">在庫 ${Number(p.currentStock || 0)}${escapeHtml(p.unit || "")}</div>
      <label>発注数<input type="number" class="supplier-order-qty" data-id="${escapeHtml(p.id)}" min="0" step="1" value="0"></label>
    </div>`).join("") : "<p>この仕入れ先の商品がありません</p>";
}

function addSupplierOrderItems() {
  const inputs = [...document.querySelectorAll("#orderSupplierPicker .supplier-order-qty")];
  const chosen = inputs.filter(input => input.value !== "" && Number(input.value) !== 0);
  if (!chosen.length) { showToast("発注する商品の数量を入力してください"); return false; }
  if (chosen.some(input => !Number.isSafeInteger(Number(input.value)) || Number(input.value) < 0)) {
    showToast("発注数は0以上の整数で入力してください"); return false;
  }
  const supplier = document.getElementById("orderPartner").value;
  chosen.forEach(input => {
    const p = allProducts.find(product => product.id === input.dataset.id && (product.supplier || "").trim() === supplier);
    if (!p) return;
    const qty = Number(input.value), existing = currentOrderItems.find(item => item.productId === p.id);
    if (existing) existing.qty += qty;
    else currentOrderItems.push({ productId:p.id, productName:p.name, code:p.code || "", unit:p.unit || "", qty });
    input.value = "0";
  });
  renderOrderItemsEditor();
  showToast("発注表に追加しました");
  return true;
}

function closeOrderCreateModal() {
  document.getElementById("orderCreateOverlay").classList.remove("show");
}

function showOrderSelectedProductCard(p) {
  const card = document.getElementById("orderItemSelectedCard");
  if (!p) { clearOrderSelectedProductCard(); return; }
  document.getElementById("orderSelectedName").textContent = p.name || "";
  document.getElementById("orderSelectedMeta").textContent =
    `${p.code ? "コード：" + p.code + "　/　" : ""}現在庫：${p.currentStock ?? 0}${p.unit || ""}　/　僅少ライン：${p.minStock ?? 0}`;
  card.style.display = "block";
}

function clearOrderSelectedProductCard() {
  document.getElementById("orderItemSelectedCard").style.display = "none";
}

function handleOrderItemProductChange() {
  const id = document.getElementById("orderItemProduct").value;
  const p = allProducts.find(x => x.id === id);
  document.getElementById("orderItemCodeError").textContent = "";
  showOrderSelectedProductCard(p);
}

function handleOrderItemCodeLookup() {
  const input = document.getElementById("orderItemCodeInput");
  const code = input.value.trim();
  const errorEl = document.getElementById("orderItemCodeError");
  errorEl.textContent = "";
  if (!code) return;

  const supplier = document.getElementById("orderPartner").value;
  const p = allProducts.find(x => (x.supplier || "").trim() === supplier && (x.code || "").trim().toLowerCase() === code.toLowerCase());
  if (!p) {
    errorEl.textContent = `商品コード「${code}」に該当する商品が見つかりません`;
    clearOrderSelectedProductCard();
    document.getElementById("orderItemProduct").value = "";
    return;
  }
  document.getElementById("orderItemProduct").value = p.id;
  showOrderSelectedProductCard(p);
  document.getElementById("orderItemQty").focus();
  document.getElementById("orderItemQty").select();
}

function handleOrderItemAdd() {
  const productId = document.getElementById("orderItemProduct").value;
  const qty = Number(document.getElementById("orderItemQty").value);
  const p = allProducts.find(x => x.id === productId);
  if (!p) { showToast("商品コードを入力するか、商品名から選択してください"); return; }
  if ((p.supplier || "").trim() !== document.getElementById("orderPartner").value) { showToast("この仕入れ先の商品を選択してください"); return; }
  if (!Number.isSafeInteger(qty) || qty <= 0) { showToast("数量は1以上の整数で入力してください"); return; }

  const existing = currentOrderItems.find(i => i.productId === productId);
  if (existing) {
    existing.qty += qty;
  } else {
    currentOrderItems.push({ productId, productName: p.name, code: p.code || "", unit: p.unit || "", qty });
  }
  showToast(`${p.name} を追加しました`);
  document.getElementById("orderItemQty").value = 1;
  document.getElementById("orderItemCodeInput").value = "";
  document.getElementById("orderItemProduct").value = "";
  clearOrderSelectedProductCard();
  renderOrderItemsEditor();
  document.getElementById("orderItemCodeInput").focus();
}

function renderOrderItemsEditor() {
  const wrap = document.getElementById("orderItemsEditor");
  wrap.innerHTML = "";
  if (currentOrderItems.length === 0) {
    wrap.innerHTML = `<tr><td colspan="5">まだ品目がありません</td></tr>`;
    return;
  }
  currentOrderItems.forEach((item, idx) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(item.code || "―")}</td>
      <td class="inventory-name inventory-product-name">${escapeHtml(item.productName)}</td>
      <td class="order-item-count"><input type="number" class="order-editor-qty" data-idx="${idx}" min="1" step="1" value="${Number(item.qty)}"></td>
      <td>${escapeHtml(item.unit || "")}</td>
      <td><button type="button" class="slip-item-remove" data-idx="${idx}">削除</button></td>
    `;
    row.querySelector(".order-editor-qty").setAttribute("aria-label", item.productName + "の発注数");
    row.querySelector(".slip-item-remove").setAttribute("aria-label", item.productName + "を削除");
    wrap.appendChild(row);
  });
  wrap.querySelectorAll(".slip-item-remove").forEach(btn => {
    btn.addEventListener("click", () => {
      currentOrderItems.splice(Number(btn.dataset.idx), 1);
      renderOrderItemsEditor();
    });
  });
  wrap.querySelectorAll(".order-editor-qty").forEach(input => {
    input.addEventListener("change", () => {
      const qty = Number(input.value);
      if (!Number.isSafeInteger(qty) || qty < 1) { showToast("発注数は1以上の整数で入力してください"); input.value = currentOrderItems[Number(input.dataset.idx)].qty; return; }
      currentOrderItems[Number(input.dataset.idx)].qty = qty;
    });
  });
}

function generateOrderNumber() {
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  const dateStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const rand = String(Math.floor(Math.random() * 900) + 100);
  return `HCH-${dateStr}-${rand}`;
}

function handleOrderCreateSave() {
  if (!inventoryWritesAllowed()) return;
  const pending = [...document.querySelectorAll("#orderSupplierPicker .supplier-order-qty")].some(input => input.value !== "" && Number(input.value) !== 0);
  if (pending && !addSupplierOrderItems()) return;
  if (currentOrderItems.length === 0) {
    showToast("品目を1件以上追加してください");
    return;
  }
  const partner = document.getElementById("orderPartner").value.trim();
  const editorInputs = [...document.querySelectorAll("#orderItemsEditor .order-editor-qty")];
  if (editorInputs.some(input => !Number.isSafeInteger(Number(input.value)) || Number(input.value) < 1)) {
    showToast("発注数は1以上の整数で入力してください"); return;
  }
  editorInputs.forEach(input => { currentOrderItems[Number(input.dataset.idx)].qty = Number(input.value); });
  if (!partner || currentOrderItems.some(item => !allProducts.some(p => p.id === item.productId && (p.supplier || "").trim() === partner))) {
    showToast("発注表の仕入れ先と商品を確認してください"); return;
  }
  const memo = document.getElementById("orderMemo").value.trim();
  const btn = document.getElementById("orderCreateSaveBtn");
  btn.disabled = true;
  db.collection(ORDERS_COLLECTION).add({
    orderNumber: generateOrderNumber(),
    expectedDate: document.getElementById("orderExpectedDate").value,
    partner,
    memo,
    status: "draft",
    items: currentOrderItems.map(item => ({ ...item })),
    staff: currentStaffName,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(() => {
    showToast("発注案を作成しました");
    closeOrderCreateModal();
  }).catch(err => {
    console.error(err);
    showToast("発注案の作成に失敗しました");
  }).finally(() => { btn.disabled = false; });
}

// ---- 発注の詳細・ステータス管理 ----
function openOrderDetailModal(id) {
  const o = allOrders.find(x => x.id === id);
  if (!o) return;
  openOrderId = id;
  incomingOrderDisplayed={...o,items:(o.items||[]).map(i=>({...i}))};
  document.getElementById("orderDetailNumber").textContent = o.orderNumber || "";
  document.getElementById("orderDetailStatus").textContent = ORDER_STATUS_LABEL[o.status] || o.status;
  document.getElementById("orderDetailStatus").className =
    "slip-status" + (o.status === "received" ? " done" : (o.status === "cancelled" ? " cancelled" : ""));
  document.getElementById("orderDetailPartner").textContent = o.partner || "仕入先未設定";
  document.getElementById("orderDetailDate").textContent = o.createdAt && o.createdAt.toDate ? formatDateTime(o.createdAt.toDate()) : "";
  document.getElementById("orderDetailStaff").textContent = o.staff ? `作成：${o.staff}さん` : "";
  document.getElementById("orderDetailMemo").textContent = (o.expectedDate?"入荷予定日："+o.expectedDate+"　":"")+(o.memo||"");

  const isOrdered = ["ordered","part_received"].includes(o.status);
  const isReceived = o.status === "received";
  const isCancelled = o.status === "cancelled";

  const tbody = document.getElementById("orderDetailBody");
  tbody.innerHTML = "";
  (o.items || []).forEach((item, idx) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(item.productName)}</td>
      <td>${escapeHtml(item.code || "")}</td>
      <td>${item.qty}${escapeHtml(item.unit || "")}<br>累計入荷 ${item.receivedQty ?? (isReceived ? item.qty : 0)}／未入荷 ${isReceived?0:Math.max(0,Number(item.qty)-Number(item.receivedQty||0))}</td>
      <td>
        ${isOrdered
          ? `<input type="number" class="order-received-qty" data-idx="${idx}" min="0" max="${Math.max(0,Number(item.qty)-Number(item.receivedQty||0))}" value="0">`
          : `${item.receivedQty ?? (isReceived ? item.qty : "―")}${item.receivedQty != null || isReceived ? escapeHtml(item.unit || "") : ""}`}
      </td>
    `;
    tbody.appendChild(tr);
  });
  labelTableCells(tbody);

  document.getElementById("orderMarkOrderedBtn").style.display = (o.status === "draft") ? "block" : "none";
  document.getElementById("orderMarkReceivedBtn").style.display = isOrdered ? "block" : "none";
  document.getElementById("orderCancelBtn").style.display = (["draft","ordered","part_received"].includes(o.status)) ? "block" : "none";
  document.getElementById("orderDetailDoneNote").style.display = isReceived ? "block" : "none";
  document.getElementById("orderDetailCancelledNote").style.display = isCancelled ? "block" : "none";
  document.getElementById("orderReceivedQtyHint").style.display = isOrdered ? "block" : "none";

  document.getElementById("orderDetailOverlay").classList.add("show");
}

function closeOrderDetailModal() {
  openOrderId = null;incomingOrderDisplayed=null;
  document.getElementById("orderDetailOverlay").classList.remove("show");
}

// 発注の状態変更もトランザクションで保護し、入荷済みの状態を戻さない。
async function changeOrderStatus(ref, allowed, changes) {
  await db.runTransaction(async tx => {
    await requireNoActiveReset(tx);
    const doc = await tx.get(ref);
    if (!doc.exists || !allowed.includes(doc.data().status)) {
      throw Error("発注の状態が変わりました。開き直してください");
    }
    tx.update(ref, changes);
  });
}

function handleOrderMarkOrdered() {
  if (!inventoryWritesAllowed()) return;
  if (!openOrderId) return;
  changeOrderStatus(db.collection(ORDERS_COLLECTION).doc(openOrderId), ["draft"], {
    status: "ordered",
    orderedAt: firebase.firestore.FieldValue.serverTimestamp(),
    orderedBy: currentStaffName
  }).then(() => {
    showToast("発注済みにしました");
    closeOrderDetailModal();
  }).catch(err => {
    console.error(err);
    showToast(err.message || "更新に失敗しました");
  });
}

function handleOrderCancel() {
  if (!inventoryWritesAllowed()) return;
  if (!openOrderId) return;
  if (!confirm("この発注の未入荷分をキャンセルします。入荷済みの在庫・履歴は残ります。よろしいですか？")) return;
  changeOrderStatus(db.collection(ORDERS_COLLECTION).doc(openOrderId), ["draft", "ordered", "part_received"], {
    status: "cancelled",
    cancelledAt: firebase.firestore.FieldValue.serverTimestamp(),
    cancelledBy: currentStaffName
  }).then(() => {
    showToast("発注をキャンセルしました");
    closeOrderDetailModal();
  }).catch(err => {
    console.error(err);
    showToast(err.message || "更新に失敗しました");
  });
}

function inventoryQuantity(value, label) {
  if (value == null || typeof value === "boolean" ||
      (typeof value === "string" && !value.trim()) ||
      !Number.isSafeInteger(Number(value)) || Number(value) < 0) {
    throw Error(label + "は0以上の整数で入力してください");
  }
  return Number(value);
}

// Firestoreのマップのキー順に依存せず、品目と予定数量を比較する。
function inventoryItemsSignature(items) {
  return JSON.stringify((items || []).map(item => [
    item.productId, item.qty ?? null, item.plannedQty ?? null
  ]));
}

// 伝票/発注、商品在庫、履歴をまとめて確定する。読み取りは書き込みより先。
async function completeInventoryRecord(ref, displayed, enteredItems, isOrder, staff) {
  if(isOrder)return commitIncomingReceipt("order",ref.id,enteredItems.map(i=>i.receivedQty),incomingRecordState(displayed),staff);
  const quantityField = isOrder ? "receivedQty" : "checkedQty";
  const quantities = enteredItems.map(item =>
    inventoryQuantity(item[quantityField], item.productName + "の数量"));
  await db.runTransaction(async tx => {
    const operation=await requireNoActiveReset(tx);
    const recordDoc = await tx.get(ref);
    if (!recordDoc.exists) throw Error("伝票・発注が削除されています");
    const record = recordDoc.data();
    const requiredStatus = isOrder ? "ordered" : "draft";
    if (record.status !== requiredStatus) {
      throw Error("既に処理済みか、状態が変わりました。開き直してください");
    }
    if ((!isOrder && record.type !== displayed.type) ||
        inventoryItemsSignature(record.items) !== inventoryItemsSignature(displayed.items)) {
      throw Error("品目が変更されています。開き直して数量を確認してください");
    }
    if (!Array.isArray(record.items) || !record.items.length ||
        record.items.length !== quantities.length) throw Error("品目を確認してください");
    const type = isOrder ? "in" : record.type;
    if (!["in", "out"].includes(type)) throw Error("入出庫区分を確認してください");
    const items = record.items.map((item, idx) => ({
      ...item,
      [quantityField]: quantities[idx],
      ...(isOrder ? {} : { checked: !!enteredItems[idx].checked })
    }));
    const totals = new Map();
    items.forEach(item => {
      if (typeof item.productId !== "string" || !item.productId || item.productId.includes("/")) {
        throw Error("商品を確認してください");
      }
      const total = (totals.get(item.productId) || 0) + item[quantityField];
      inventoryQuantity(total, item.productName + "の合計数量");
      totals.set(item.productId, total);
    });
    if (items.length + totals.size + 1 > 500) throw Error("品目数が多すぎます。分けて登録してください");
    const products = await Promise.all([...totals].map(async ([id, qty]) => {
      const productRef = db.collection(COLLECTION).doc(id);
      const doc = await tx.get(productRef);
      if (!doc.exists) throw Error("商品が削除されています：" + id);
      const product = doc.data();
      if(type==="out")requireShippingActive(product,operation);
      const stock = inventoryStockQuantity(product.currentStock ?? 0, product.name + "の在庫");
      const reserved = inventoryQuantity(product.reservedStock ?? 0, product.name + "の準備分");
      const next = stock + (type === "in" ? qty : -qty);
      if (type === "out" && next < reserved) throw Error("準備分を除く在庫が不足しています：" + product.name);
      inventoryStockQuantity(next, product.name + "の反映後在庫");
      return { productRef, next, id, product };
    }));
    if(type==="out"){
      const master=new Map(products.map(p=>[p.id,p.product]));
      assertInspectionComplete(record,enteredItems,record.items.map(i=>shippingPaperBox(master.get(i.productId))));
    }
    products.forEach(({ productRef, next, product }) => tx.update(productRef, { currentStock: next, ...inventoryStockAudit(product.currentStock??0,next,staff) }));
    items.forEach(item => tx.set(db.collection(MOVEMENTS_COLLECTION).doc(), {
      productId: item.productId,
      productName: item.productName,
      unit: item.unit || "",
      type,
      qty: item[quantityField],
      note: isOrder ? `発注 ${record.orderNumber} の入荷反映` : `伝票 ${record.slipNumber} による検品反映`,
      staff,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }));
    tx.update(ref, isOrder ? {
      items, status: "received",
      receivedAt: firebase.firestore.FieldValue.serverTimestamp(), receivedBy: staff
    } : {
      items, status: "done", ...(type==="out"?{shippingPolicyVersion:1,stockPosted:true}:{}),
      completedAt: firebase.firestore.FieldValue.serverTimestamp(), completedBy: staff
    });
  });
}

function handleOrderMarkReceived() {
  if (!inventoryWritesAllowed()) return;
  const o = incomingOrderDisplayed?.id===openOrderId?incomingOrderDisplayed:null;
  const btn = document.getElementById("orderMarkReceivedBtn");
  if (!o || btn.disabled) return;
  let items;
  try {
    items = (o.items || []).map((item, idx) => {
      const input = document.querySelector(`.order-received-qty[data-idx="${idx}"]`);
      if (!input) throw Error("発注表を開き直して数量を確認してください");
      return { ...item, receivedQty: inventoryQuantity(input.value, item.productName + "の入荷数") };
    });
  } catch (err) { showToast(err.message); return; }
  const orderRef = db.collection(ORDERS_COLLECTION).doc(o.id);
  btn.disabled = true;
  btn.textContent = "反映中...";
  completeInventoryRecord(orderRef, o, items, true, currentStaffName).then(() => {
    showToast("入荷を記録し、在庫に反映しました");
    closeOrderDetailModal();
  }).catch(err => {
    console.error(err);
    showToast(err.message || "反映に失敗しました");
  }).finally(() => {
    btn.disabled = false;
    btn.textContent = "今回の入荷分を在庫に反映";
  });
}

// ===================== Phase3: カメラでのQRスキャン =====================
function openScanModal(mode) {
  scanMode = mode;
  if (mode === "slip-item") pendingSlipScanCode = null;
  document.getElementById("scanModalTitle").textContent =
    mode === "slip-item" ? "商品QRをスキャン（検品）" : "QRコードをスキャン";
  document.getElementById("scanHint").textContent =
    mode === "slip-item" ? "現品のQRと検品シールのQRを順に1回ずつスキャンしてください（2回で1件確認）" : "商品または伝票のQRコードにカメラを向けてください";
  const stepStatus = document.getElementById("scanStepStatus");
  if (mode === "slip-item") {
    stepStatus.style.display = "block";
    stepStatus.style.color = "#8a8272";
    stepStatus.textContent = "① 現品または検品シールのどちらか一方をスキャンしてください";
  } else {
    stepStatus.style.display = "none";
  }
  document.getElementById("scanError").textContent = "";
  document.getElementById("scanOverlay").classList.add("show");
  startScanCamera();
}

function closeScanModal() {
  stopScanCamera();
  document.getElementById("scanOverlay").classList.remove("show");
  if (slipScannerActive && document.getElementById("slipDetailOverlay").classList.contains("show")) {
    document.getElementById("slipItemScannerInput").focus();
  }
}

function startScanCamera() {
  const video = document.getElementById("scanVideo");
  if (typeof jsQR === "undefined") {
    document.getElementById("scanError").textContent = "QR読み取りライブラリの読み込みに失敗しました。通信環境をご確認の上、再読み込みしてください。";
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    document.getElementById("scanError").textContent = "このブラウザはカメラ読み取りに対応していません";
    return;
  }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } })
    .then(stream => {
      scanStream = stream;
      video.srcObject = stream;
      video.play();
      scanRAF = requestAnimationFrame(scanTick);
    })
    .catch(err => {
      console.error(err);
      document.getElementById("scanError").textContent = "カメラを起動できませんでした（ブラウザのカメラ権限をご確認ください）";
    });
}

function stopScanCamera() {
  if (scanRAF) cancelAnimationFrame(scanRAF);
  scanRAF = null;
  if (scanStream) {
    scanStream.getTracks().forEach(t => t.stop());
    scanStream = null;
  }
  const video = document.getElementById("scanVideo");
  if (video) video.srcObject = null;
}

function scanTick() {
  const video = document.getElementById("scanVideo");
  const canvas = document.getElementById("scanCanvas");
  if (video && video.readyState === video.HAVE_ENOUGH_DATA) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "dontInvert" });
    if (code && code.data) {
      handleScanResult(code.data);
      return;
    }
  }
  scanRAF = requestAnimationFrame(scanTick);
}

function extractScannedId(text) {
  const issued=findInspectionCode(String(text).trim());
  if(issued)return {type:"inspection",id:issued.unit.productId,slipId:issued.slip.id,itemIndex:issued.unit.itemIndex,unitIndex:issued.unit.unitIndex,jan:true};
  const mark = text.indexOf("#inspection=");
  if (mark !== -1) {
    const params = new URLSearchParams(text.slice(mark + 1));
    return { type: "inspection", id: params.get("product") || "", slipId: params.get("inspection") || "", itemIndex: Number(params.get("item") ?? NaN), unitIndex: Number(params.get("unit") ?? NaN) };
  }
  const pm = text.match(/#product=([^&]+)/);
  if (pm) return { type: "product", id: decodeURIComponent(pm[1]) };
  const sm = text.match(/#(?:slip|s)=([^&]+)/) || text.match(/\/s\.html#([^&]+)/);
  if (sm) return { type: "slip", id: decodeURIComponent(sm[1]) };
  return { type: "unknown", id: text.trim() };
}

function handleScanResult(text) {
  const parsed = extractScannedId(text);

  if (scanMode === "slip-item") {
    handleSlipItemVerifyScan(text);
    // 検品モードは閉じずに継続スキャン。連続検知を防ぐため少し間を空けて再開
    setTimeout(() => {
      if (document.getElementById("scanOverlay").classList.contains("show")) {
        scanRAF = requestAnimationFrame(scanTick);
      }
    }, 1200);
    return;
  }

  if(isSlipBarcodeCandidate(text)){closeScanModal();void openSlipBarcode(text);return;}
  let { type, id } = parsed;
  if (type === "unknown") {
    const productId = resolveScannedProductId(text);
    if (productId) { type = "product"; id = productId; }
    else if (allSlips.find(s => s.id === id)) type = "slip";
  }

  if (type === "inspection") {
    const slip = allSlips.find(x => x.id === parsed.slipId);
    stopScanCamera();
    closeScanModal();
    if (slip) { switchTab("slips"); openSlipDetailModal(slip.id); }
    else showToast("検品QRの伝票が見つかりません");
  } else if (type === "product") {
    const p = allProducts.find(x => x.id === id);
    stopScanCamera();
    closeScanModal();
    if (p) openMoveModal(p.id); else showToast("該当する商品が見つかりません");
  } else if (type === "slip") {
    closeScanModal();
    void openScannedSlip(id);
  } else {
    document.getElementById("scanError").textContent = "認識できませんでした。もう一度お試しください。";
    scanRAF = requestAnimationFrame(scanTick);
  }
}

// ===================== Phase3.5: 警告音・バイブレーション =====================
let sharedAudioCtx = null;
function getAudioCtx() {
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

// ページ内の最初のタップ／クリックでAudioContextの再生許可を得ておく
// （こうしておかないと、スキャン時にresume()が間に合わず音が出ないことがある）
function unlockAudioCtx() {
  const ctx = getAudioCtx();
  if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  document.removeEventListener("click", unlockAudioCtx);
  document.removeEventListener("touchend", unlockAudioCtx);
  document.removeEventListener("keydown", unlockAudioCtx);
}
document.addEventListener("click", unlockAudioCtx);
document.addEventListener("touchend", unlockAudioCtx);
document.addEventListener("keydown", unlockAudioCtx);

function playTone(freq, durationMs, type) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const fire = () => {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      osc.start();
      osc.stop(ctx.currentTime + durationMs / 1000);
    } catch (e) { console.error(e); }
  };
  // resume()の完了を待ってから鳴らす（サスペンド中に鳴らそうとすると無音になるため）
  if (ctx.state === "suspended") {
    ctx.resume().then(fire).catch(() => {});
  } else {
    fire();
  }
}

function playSuccessBeep() {
  playTone(880, 100, "sine");
  if (navigator.vibrate) navigator.vibrate(40);
}

function playInspectionComplete(){
  playTone(784,140,"sine");
  setTimeout(()=>playTone(988,140,"sine"),170);
  setTimeout(()=>playTone(1319,320,"sine"),340);
  if(navigator.vibrate)navigator.vibrate([80,60,80,60,200]);
}
function outgoingInspectionFinished(s){
  const required=shippingRequiredMask(s);
  if(!required.some(Boolean))return false;
  try{const counts=inspectionCounts(s);return s.items.every((item,i)=>!required[i]||counts[i]===Number(item.plannedQty));}catch(e){return false;}
}
function playWarningAlert() {
  playTone(220, 180, "square");
  setTimeout(() => playTone(220, 180, "square"), 220);
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}

// ===================== Phase2: 入出庫（検品スキャン処理） =====================
// 検品シール方式：現品のQRと検品シールのQRを順にスキャンし、異なる種類のQRが同じ商品を指していれば1件確認とする
function setSlipScanStatus(message, warning) {
  const status = document.getElementById("slipScanStatus");
  if (status) {
    status.textContent = message;
    status.className = warning ? "scan-warning" : "scan-ready";
  }
}

function handleLegacySlipItemVerifyScan(text) {
  const slip = allSlips.find(s => s.id === openSlipId);
  if (!slip || slip.status === "done") return showToast("伝票を開くか、完了状態を確認してください");
  const parsed = extractScannedId(text);
  const productId = resolveScannedProductId(text);
  const role = parsed.type === "inspection" ? "inspection" : "product";
  const index = role === "inspection" ? parsed.itemIndex : (slip.items || []).findIndex(i => i.productId === productId);
  const item = slip.items?.[index];
  const fail = message => {
    playWarningAlert();
    showToast(message);
    setSlipScanStatus(message, true);
    const status = document.getElementById("scanStepStatus");
    if (status) { status.textContent = message; status.style.color = "var(--warn-text, #a3392b)"; }
  };
  if (!item || item.productId !== productId ||
      (role === "inspection" && (parsed.slipId !== openSlipId ||
        !Number.isSafeInteger(index) || index < 0 ||
        !Number.isSafeInteger(parsed.unitIndex) || parsed.unitIndex < 1 ||
        parsed.unitIndex > Number(item.plannedQty)))) {
    pendingSlipScanCode = null;
    return fail("⚠️ この伝票の商品・検品QRではありません");
  }
  const token = role === "inspection" ? `${parsed.slipId}:${index}:${parsed.unitIndex}` : null;
  if (token && inspectedLabelTokens.has(token)) {
    pendingSlipScanCode = null;
    return fail("⚠️ この検品シールは既に読み取り済みです");
  }
  const scan = { role, productId, index, token };
  if (!pendingSlipScanCode) {
    pendingSlipScanCode = scan;
    playTone(660, 60, "sine");
    const message = role === "product" ? "① 商品QRを確認 → ② 検品用シールのQRを読んでください" : "① 検品用QRを確認 → ② 商品に貼ったQRを読んでください";
    showToast(message);
    setSlipScanStatus(message, false);
    const status = document.getElementById("scanStepStatus");
    if (status) { status.textContent = message; status.style.color = "var(--indigo-deep)"; }
    return;
  }
  const first = pendingSlipScanCode;
  if (first.role === role) return fail("⚠️ 同じ種類のQRです。商品QRと検品用QRを1回ずつ読んでください");
  pendingSlipScanCode = null;
  if (first.productId !== productId) return fail("⚠️ 商品QRと検品用QRの商品が一致しません");
  const inspection = role === "inspection" ? scan : first;
  if (handleSlipItemScan(productId, inspection.index)) {
    inspectedLabelTokens.add(inspection.token);
    const message = `✅ ${item.productName || "商品"} を確認しました。次の現品を読み取ってください。`;
    setSlipScanStatus(message, false);
    const status = document.getElementById("scanStepStatus");
    if (status) { status.textContent = message; status.style.color = "var(--ok-text, #0f6e56)"; }
  }
}

function resolveScannedProductId(text) {
  const parsed = extractScannedId(text);
  if (parsed.type === "slip") return null;
  if (parsed.type === "inspection") return parsed.id || null;
  const numbered = allProducts.filter(p => p.barcode === parsed.id || (p.barcodeAliases || []).includes(parsed.id));
  if (numbered.length) return numbered.length === 1 ? numbered[0].id : null;
  const byId = allProducts.find(p => p.id === parsed.id);
  if (byId) return byId.id;
  const code = parsed.id.normalize("NFKC").toLowerCase();
  const matches = allProducts.filter(p => String(p.code || "").trim().normalize("NFKC").toLowerCase() === code);
  return matches.length === 1 ? matches[0].id : null;
}

function handleSlipItemScan(productId, itemIndex = null) {
  const s = allSlips.find(x => x.id === openSlipId);
  if (!s || s.status === "done") { showToast("伝票が開かれていないか、検品完了済みです"); return false; }
  const idx = itemIndex === null ? (s.items || []).findIndex(it => it.productId === productId) : itemIndex;

  if (!s.items?.[idx] || s.items[idx].productId !== productId) {
    playWarningAlert();
    showToast("⚠️ この伝票に含まれない商品です");
    return false;
  }

  const qtyInput = document.querySelector(`.slip-check-qty[data-idx="${idx}"]`);
  const checkBox = document.querySelector(`.slip-check-box[data-idx="${idx}"]`);
  const planned = s.items[idx].plannedQty;
  const name = s.items[idx].productName;
  const unit = s.items[idx].unit || "";
  if (!qtyInput) return false;

  const current = Number(qtyInput.value) || 0;

  if (current >= planned) {
    // 数量超過（規定数に達しているのにさらにスキャンされた）
    playWarningAlert();
    showToast(`⚠️ 数量超過：${name} は既に${planned}${unit}に達しています`);
    return false;
  }

  const next = current + 1;
  qtyInput.value = next;
  if (checkBox) checkBox.checked = next >= planned;
  playSuccessBeep();
  showToast(`${name}：${next}/${planned}${unit} 確認`);
  return true;
}

// ===================== Phase3.5: ハンディスキャナー（キーボード入力）対応 =====================
function handleScannerWedgeInput(inputEl, mode) {
  clearTimeout(slipWedgeTimers.get(inputEl));slipWedgeTimers.delete(inputEl);
  const text = inputEl.value.trim();
  inputEl.value = "";
  if (!text) return;

  const parsed = extractScannedId(text);

  if (mode === "slip-item") {
    if (!slipScannerActive) return;
    handleSlipItemVerifyScan(text);
    inputEl.focus();
    return;
  }

  if(isSlipBarcodeCandidate(text)){void openSlipBarcode(text);inputEl.focus();return;}
  let { type, id } = parsed;
  if (type === "unknown") {
    const productId = resolveScannedProductId(text);
    if (productId) { type = "product"; id = productId; }
    else if (allSlips.find(s => s.id === id)) type = "slip";
  }

  if (type === "inspection") {
    const slip = allSlips.find(x => x.id === parsed.slipId);
    if (slip) { switchTab("slips"); openSlipDetailModal(slip.id); }
    else showToast("検品QRの伝票が見つかりません");
  } else if (type === "product") {
    const p = allProducts.find(x => x.id === id);
    if (p) openMoveModal(p.id); else showToast("該当する商品が見つかりません");
  } else if (type === "slip") {
    void openScannedSlip(id);
  } else {
    showToast("認識できませんでした");
  }
  inputEl.focus();
}

function handleSlipComplete() {
  if (!inventoryWritesAllowed()) return;
  const s = allSlips.find(x => x.id === openSlipId);
  const btn = document.getElementById("slipDetailCompleteBtn");
  if (!s || btn.disabled) return;
  let items;
  try {
    items = (s.items || []).map((item, idx) => {
      const input = document.querySelector(`.slip-check-qty[data-idx="${idx}"]`);
      const checkBox = document.querySelector(`.slip-check-box[data-idx="${idx}"]`);
      if (!input) throw Error("伝票を開き直して数量を確認してください");
      return {
        ...item,
        checkedQty: inventoryQuantity(input.value, item.productName + "の確認数"),
        checked: !!checkBox?.checked
      };
    });
  } catch (err) { showToast(err.message); return; }
  if(s.type==="out") {
    try{assertInspectionComplete(s,items);}catch(e){showToast(e.message);return;}
  }
  if (!confirm(s.type==="out"?"以下の出荷数量を確認してください。\n"+items.map(i=>`${i.code||""} ${i.productName}：${i.checkedQty}${i.unit||"個"}`).join("\n")+"\n出荷を確定し、全明細の在庫を減らします。よろしいですか？":"検品を完了し、在庫に反映します。よろしいですか？")) return;
  const slipRef = db.collection(SLIPS_COLLECTION).doc(s.id);
  btn.disabled = true;
  btn.textContent = "反映中...";
  completeInventoryRecord(slipRef, s, items, false, currentStaffName).then(() => {
    showToast(s.type==="out"?"出荷を確定し、在庫に反映しました":"検品を完了し、在庫に反映しました");
    closeSlipDetailModal();
  }).catch(err => {
    console.error(err);
    showToast(err.message || "反映に失敗しました");
  }).finally(() => {
    btn.disabled = false;
    btn.textContent = s.type==="out"?"出荷確定・在庫に反映":"検品完了として記録する";
  });
}

// ===================== 商品登録 =====================
function handleRegisterSubmit() {
  if (!inventoryWritesAllowed()) return;
  const variant = productVariantData(document.getElementById("regName").value,document.getElementById("regColor").value);
  const name = variant.name;
  const code = document.getElementById("regCode").value.trim();
  const supplier = document.getElementById("regSupplier").value.trim();
  const lot = document.getElementById("regLot").value.trim();
  const category = document.getElementById("regCategory").value;
  const unit = document.getElementById("regUnit").value.trim() || "個";
  const price = Number(document.getElementById("regPrice").value) || 0;
  let packSize;try{packSize=disasterQ(document.getElementById("regPackSize").value,"箱の入数");if(packSize<1)throw Error("箱の入数は1以上で入力してください");}catch(e){return showToast(e.message);}
  const stock = Number(document.getElementById("regStock").value) || 0;
  const minStock = Number(document.getElementById("regMinStock").value) || 0;
  const note = document.getElementById("regNote").value.trim();

  if (!name) {
    showToast("商品名を入力してください");
    return;
  }

  db.collection(COLLECTION).add({
    ...variant, code, supplier, lot, category, unit, disasterPackSize:packSize,
    price,
    currentStock: stock, ...inventoryStockAudit(0,stock),
    minStock: minStock,
    note,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(() => {
    showToast("商品を登録しました");
    document.getElementById("regName").value = "";
    document.getElementById("regColor").value = "";
    document.getElementById("regCode").value = "";
    document.getElementById("regSupplier").value = "";
    document.getElementById("regLot").value = "";
    document.getElementById("regUnit").value = "個";
    document.getElementById("regPackSize").value = "1";
    document.getElementById("regPrice").value = "";
    document.getElementById("regStock").value = 0;
    document.getElementById("regMinStock").value = 3;
    document.getElementById("regNote").value = "";
    switchTab("list");
  }).catch(err => {
    console.error(err);
    showToast("登録に失敗しました");
  });
}

// ===================== 商品編集 =====================
function openEditModal(id) {
  if (barcodeEditSaveBusy) return showToast("保存中です。完了をお待ちください");
  clearBarcodeEditStatus();
  const p = allProducts.find(x => x.id === id);
  if (!p) return;
  editingId = id;
  document.getElementById("editName").value = productVariantFields(p).name;
  document.getElementById("editColor").value = productVariantFields(p).color;
  document.getElementById("editCode").value = p.code || "";
  document.getElementById("editBarcode").value = p.barcode || "";
  document.getElementById("editSupplier").value = p.supplier || "";
  document.getElementById("editLot").value = p.lot || "";
  document.getElementById("editCategory").value = categoryLabel(p.category) || CATEGORIES[0];
  document.getElementById("editUnit").value = p.unit || "";
  document.getElementById("editPackSize").value = p.disasterPackSize || 1;
  document.getElementById("editPrice").value = p.price ?? "";
  document.getElementById("editStock").value = p.currentStock ?? 0;
  document.getElementById("editMinStock").value = p.minStock ?? 0;
  document.getElementById("editNote").value = p.note || "";
  document.getElementById("editOverlay").classList.add("show");
}

function closeEditModal() {
  clearBarcodeEditStatus();
  editingId = null;
  document.getElementById("editOverlay").classList.remove("show");
}

function handleEditSave() {
  if (barcodeEditSaveBusy) return;
  if (!inventoryWritesAllowed()) return;
  if (!editingId) return;
  const targetId = editingId;
  let packSize;try{packSize=disasterQ(document.getElementById("editPackSize").value,"箱の入数");if(packSize<1)throw Error("箱の入数は1以上で入力してください");}catch(e){return showToast(e.message);}
  const data = {
    disasterPackSize:packSize,
    ...productVariantData(document.getElementById("editName").value,document.getElementById("editColor").value),
    code: document.getElementById("editCode").value.trim(),
    supplier: document.getElementById("editSupplier").value.trim(),
    lot: document.getElementById("editLot").value.trim(),
    category: document.getElementById("editCategory").value,
    unit: document.getElementById("editUnit").value.trim(),
    price: Number(document.getElementById("editPrice").value) || 0,
    currentStock: Number(document.getElementById("editStock").value) || 0,
    minStock: Number(document.getElementById("editMinStock").value) || 0,
    note: document.getElementById("editNote").value.trim()
  };
  const existing = allProducts.find(p => p.id === editingId);
  if (data.currentStock < Number(existing?.reservedStock || 0) && data.currentStock < Number(existing?.currentStock || 0)) {
    showToast("月始祭準備分を下回る在庫数にはできません");
    return;
  }
  if (!data.name || !Number.isFinite(data.price) || data.price < 0) return showToast("商品名と売価を確認してください");
  const requested = document.getElementById("editBarcode").value.trim();
  const formState = barcodeEditFormState();
  clearBarcodeEditStatus();setBarcodeEditBusy(true);
  ensureProductBarcode(targetId, requested, data)
    .then(() => { renderProductList();showToast("保存しました"); if (editingId === targetId) closeEditModal(); })
    .catch(error => showBarcodeEditFailure(error,targetId,requested,data,formState))
    .finally(() => setBarcodeEditBusy(false));
}

function handleEditDelete() {
  if (!inventoryWritesAllowed()) return;
  if (!editingId) return;
  if (!confirm("この商品を削除しますか？")) return;
  db.collection(COLLECTION).doc(editingId).delete()
    .then(() => { showToast("削除しました"); closeEditModal(); })
    .catch(err => { console.error(err); showToast("削除に失敗しました"); });
}

// ===================== トースト =====================
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

// ===================== 試作運用：棚卸し・月始祭・防災用品 =====================
const $w = id => document.getElementById(id);
const integer = value => Number.isInteger(Number(value)) && Number(value) >= 0;
const safe = value => escapeHtml(String(value ?? ""));
const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
const dateLabel = value => value && value.toDate ? formatDateTime(value.toDate()) : "―";
const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2,"0")}`; };
function initWorkModules() {
  // HTML がまだ旧版でも、ログインボタンの登録を止めない。
  if (!$w("stocktakeDate")) return;
  $w("stocktakeDate").value = todayDateInputValue();
  $w("festivalMonth").value = currentMonth();
  $w("bulkModeBtn").onclick = () => { bulkMode = !bulkMode; bulkSelected.clear(); updateBulkButton(); renderProductList(); };
  $w("bulkDeleteBtn").onclick = bulkDeleteProducts;
  $w("bulkSelectAllBtn").onclick = () => toggleVisibleSelection("#productList .bulk-check", bulkSelected);
  $w("historySelectAllBtn").onclick = () => toggleVisibleSelection("#historyList .history-check", historySelected);
  $w("historyDeleteBtn").onclick = () => deleteSelectedRecords(MOVEMENTS_COLLECTION, historySelected, allMovements, "入出庫履歴");
  $w("slipSelectAllBtn").onclick = () => toggleVisibleSelection("#slipList .slip-check-select", slipSelected);
  $w("slipDeleteBtn").onclick = () => deleteSelectedRecords(SLIPS_COLLECTION, slipSelected, allSlips, "伝票・検品");
  $w("stocktakeLoadBtn").onclick = loadStocktake;
  $w("stocktakeRefreshBooksBtn").onclick = refreshStocktakeBooks;
  $w("stocktakeDate").onchange = () => { stocktakeRecord=null; stocktakeFestival=null; renderStocktake(); loadStocktake(); };
  $w("stocktakeSaveBtn").onclick = saveStocktake;
  $w("stocktakeApplyBtn").onclick = applyStocktake;
  $w("stocktakePrintBtn").onclick = () => printWork("stocktake");
  $w("festivalLoadBtn").onclick = loadFestival;
  $w("festivalMonth").onchange = () => { festivalRecord=null; renderFestival(); loadFestival(); };
  $w("festivalSaveBtn").onclick = saveFestival;
  $w("festivalCopyPlanBtn").onclick = copyFestivalPlan;
  $w("festivalCommitBtn").onclick = () => changeFestival(true);
  $w("festivalReturnBtn").onclick = () => changeFestival(false);
  $w("festivalPrintBtn").onclick = () => printWork("festival");
  if ($w("festivalPreparedPrintBtn")) $w("festivalPreparedPrintBtn").onclick = () => printWork("festival", true);
  $w("festivalSettleBtn").onclick = settleFestival;
  initDisasterOps();
  ["stocktake", "festival"].forEach(type => {
    const category = $w(`${type}Category`), search = $w(`${type}Search`), sort = $w(`${type}Sort`);
    if (category && search && sort) {
      category.onchange = search.oninput = sort.onchange = () => applyWorkTableView(type);
    }
  });
}
function applyWorkTableView(type) {
  const body=$w(`${type}Rows`), category=$w(`${type}Category`), search=$w(`${type}Search`), sort=$w(`${type}Sort`);
  if(!body||!category||!search||!sort)return;
  const rows=[...body.querySelectorAll("tr")];
  const selected=category.value;
  const genres=[...new Set(rows.map(row=>row.dataset.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));
  category.replaceChildren(category.options[0],...genres.map(genre=>new Option(genre,genre)));
  category.value=genres.includes(selected)?selected:"";
  const term=search.value.trim().normalize("NFKC").toLowerCase();
  const compare=(a,b)=>a.localeCompare(b,"ja",{numeric:true,sensitivity:"base"});
  rows.sort((a,b)=>{
    if(type==="festival"&&["progress","progress-desc"].includes(sort.value)){const rank=sort.value==="progress-desc"?{done:0,partial:1,waiting:2,unset:3,legacy:4}:{waiting:0,partial:1,done:2,unset:3,legacy:4},delta=rank[festivalProgressKey(a)]-rank[festivalProgressKey(b)];return delta||compare(a.dataset.name,b.dataset.name);}
    if(sort.value==="stock-desc")return Number(b.dataset.stock)-Number(a.dataset.stock)||compare(a.dataset.name,b.dataset.name);
    if(sort.value==="category")return compare(a.dataset.category,b.dataset.category)||compare(a.dataset.name,b.dataset.name);
    if(sort.value==="code")return compare(a.dataset.code||"\uffff",b.dataset.code||"\uffff")||compare(a.dataset.name,b.dataset.name);
    return compare(a.dataset.name,b.dataset.name);
  });
  let visible=0;
  rows.forEach(row=>{
    body.appendChild(row);
    const matchesCategory=!category.value||row.dataset.category===category.value;
    const matchesText=!term||`${row.dataset.name} ${row.dataset.code}`.normalize("NFKC").toLowerCase().includes(term);
    const status=type==="festival"?document.getElementById("festivalProgressFilter").value:"";
    const matchesStatus=!status||festivalProgressKey(row)===status;
    row.style.display=matchesCategory&&matchesText&&matchesStatus?"":"none";
    if(matchesCategory&&matchesText&&matchesStatus)visible++;
  });
  $w(`${type}FilterCount`).textContent=`${visible} / ${rows.length}件を表示`;
  if(type==="festival") renderFestivalPrepared();
}
function updateBulkButton() {
  $w("bulkModeBtn").textContent = bulkMode ? "選択を終了" : "商品を選択（印刷・削除）";
  $w("inventoryPrintBtn").style.display = bulkMode ? "inline-block" : "none";
  $w("inventoryPrintBtn").textContent = `選択した在庫を印刷（${bulkSelected.size}件）`;
  $w("inventoryPrintBtn").disabled = !bulkSelected.size;
  $w("bulkDeleteBtn").style.display = bulkMode ? "inline-block" : "none";
  $w("bulkDeleteBtn").textContent = `選択した商品を削除（${bulkSelected.size}件）`;
  if ($w("bulkSelectAllBtn")) $w("bulkSelectAllBtn").style.display = bulkMode ? "inline-block" : "none";
}
function updateSelectionButtons() {
  if ($w("historyDeleteBtn")) $w("historyDeleteBtn").textContent = `選択した履歴を削除（${historySelected.size}件）`;
  if ($w("slipDeleteBtn")) $w("slipDeleteBtn").textContent = `選択した伝票を削除（${slipSelected.size}件）`;
}
function toggleVisibleSelection(selector, selected) {
  const boxes = [...document.querySelectorAll(selector)];
  if (!boxes.length) return showToast("表示中の項目がありません");
  const allChecked = boxes.every(box => selected.has(box.dataset.id));
  boxes.forEach(box => {
    box.checked = !allChecked;
    if (allChecked) selected.delete(box.dataset.id); else selected.add(box.dataset.id);
  });
  updateBulkButton(); updateSelectionButtons();
  showToast(allChecked ? `${boxes.length}件の選択を解除しました` : `${boxes.length}件を選択しました`);
}
// 伝票削除は、対象の内容を確認してから確定する。在庫数は変更しない。
let slipDeleteConfirmBusy=false;
function slipDeletionSummary(s){
  const date=s.postingDate||(s.createdAt?.toDate?formatDateTime(s.createdAt.toDate()):'―');
  return [`${s.type==='in'?'入荷伝票':'出荷伝票'}　伝票番号：${s.slipNumber||s.sourceSlipNumber||'未設定'}`,`計上日／作成日：${date}　状態：${s.status==='done'?'入出荷完了':'未確定'}`,`出荷先：${[s.destinationCode,s.shipTo].filter(Boolean).join(' ')||'―'}`,`取扱先／仕入れ先：${[s.handlingCode,s.partner].filter(Boolean).join(' ')||'―'}`,`受注番号：${s.orderNo||s.customerOrderNo||'―'}`,`伝票ID：${s.id}`, ...(s.items||[]).map(i=>`${i.code||''} ${i.productName||i.name||'商品名未設定'}　${i.plannedQty??i.qty??0}${i.unit||'個'}${i.unitPrice!=null?'　単価 ¥'+Number(i.unitPrice).toLocaleString('ja-JP'):''}`)].join('\n');
}
function confirmSlipDeletion(records){
  const dialog=$w('slipDeleteDialog'),title=$w('slipDeleteTitle'),content=$w('slipDeleteContents'),question=$w('slipDeleteQuestion');
  title.textContent=`削除する伝票の確認（${records.length}件）`;
  question.textContent=records.length===1?'この伝票を削除します。よろしいですか？':`表示した${records.length}件の伝票を削除します。よろしいですか？`;
  content.replaceChildren();for(const record of records){const block=document.createElement('pre');block.className='slip-delete-record';block.textContent=slipDeletionSummary(record);content.appendChild(block);}
  if(typeof dialog.showModal!=='function')return Promise.resolve(confirm(records.map(slipDeletionSummary).join('\n\n')+'\n\n'+question.textContent+'\n伝票の削除では現在庫数は変更されません。'));
  return new Promise(resolve=>{
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;dialog.removeEventListener('cancel',cancel);dialog.removeEventListener('close',closed);$w('slipDeleteConfirmBtn').onclick=null;$w('slipDeleteCancelBtn').onclick=null;if(dialog.open)dialog.close();resolve(value);};
    const cancel=event=>{event.preventDefault();finish(false);},closed=()=>finish(false);
    $w('slipDeleteConfirmBtn').onclick=()=>finish(true);$w('slipDeleteCancelBtn').onclick=()=>finish(false);
    dialog.addEventListener('cancel',cancel);dialog.addEventListener('close',closed);dialog.showModal();$w('slipDeleteCancelBtn').focus();
  });
}
async function deleteSelectedRecords(collection, selected, records, label) {
  if (!inventoryWritesAllowed()) return;
  const ids = [...selected].filter(id => records.some(record => record.id === id));
  if (!ids.length) return showToast("削除する項目を選択してください");
  const isSlip=collection===SLIPS_COLLECTION;
  if(isSlip&&slipDeleteConfirmBusy)return;
  const chosen=isSlip?ids.map(id=>records.find(r=>r.id===id)):[],states=new Map(chosen.map(r=>[r.id,JSON.stringify(r)]));
  try {
    if(isSlip){slipDeleteConfirmBusy=true;$w('slipDeleteBtn').disabled=true;if(!await confirmSlipDeletion(chosen))return;
      if(!inventoryWritesAllowed())return;
      if(ids.some(id=>{const current=allSlips.find(r=>r.id===id);return !current||JSON.stringify(current)!==states.get(id);})){showToast('確認中に伝票の内容が変わりました。内容を確認し直してから削除してください');return;}
    }else{
      const typed=prompt(`${label}を${ids.length}件削除します。履歴・伝票の削除では現在庫数は変更されません。確認のため件数「${ids.length}」を入力してください。`);
      if(typed!==String(ids.length))return;
    }
    for (let i=0; i<ids.length; i+=400) {
      const batch=db.batch(), chunk=ids.slice(i,i+400);
      chunk.forEach(id => batch.delete(db.collection(collection).doc(id)));
      await batch.commit(); chunk.forEach(id => selected.delete(id));
    }
    updateSelectionButtons(); showToast(`${ids.length}件を削除しました`);
  } catch(err) { console.error(err); showToast("削除が途中で止まりました。選択状態を確認してください"); }
  finally{if(isSlip){slipDeleteConfirmBusy=false;$w('slipDeleteBtn').disabled=false;}}
}
async function bulkDeleteProducts() {
  if (!inventoryWritesAllowed()) return;
  const ids = [...bulkSelected].filter(id => allProducts.some(p => p.id === id));
  if (!ids.length) return showToast("商品を選択してください");
  const typed = prompt(`${ids.length}件の商品詳細を削除します。伝票・入出庫の履歴は残ります。確認のため件数「${ids.length}」を入力してください。`);
  if (typed !== String(ids.length)) return;
  const btn = $w("bulkDeleteBtn"); btn.disabled = true;
  try {
    // Firestore のバッチ上限を考慮。途中失敗時は残りを選択状態で保持する。
    for (let i=0; i<ids.length; i+=400) {
      const batch = db.batch();
      ids.slice(i,i+400).forEach(id => batch.delete(db.collection(COLLECTION).doc(id)));
      await batch.commit();
      ids.slice(i,i+400).forEach(id => bulkSelected.delete(id));
    }
    showToast(`${ids.length}件を削除しました`);
  } catch (err) { console.error(err); showToast("削除が途中で止まりました。残りの選択を確認してください"); }
  finally { btn.disabled = false; updateBulkButton(); renderProductList(); }
}
function printWork(tab, preparedOnly=false) {
  const panel=$w("tab"+tab[0].toUpperCase()+tab.slice(1));
  if(panel?.style.display==="none") switchTab(tab);
  if(preparedOnly) renderFestivalPrepared();
  document.body.classList.toggle("prepared-print", preparedOnly);
  document.body.classList.add("work-print");
  setTimeout(() => window.print(), 150);
}
window.addEventListener("afterprint", () => document.body.classList.remove("work-print", "prepared-print", "label-print", "slip-print", "order-print"));
// ===================== 棚卸し：倉庫＋翌月の月始祭準備分 =====================
const stocktakeKey = () => $w("stocktakeDate").value;
const festivalKey = () => $w("festivalMonth").value;
function nextFestivalMonth(date) {
  const [year,month]=date.split("-").map(Number);
  if (!year || !month) return "";
  return month===12 ? `${year+1}-01` : `${year}-${String(month+1).padStart(2,"0")}`;
}
function stagedForStocktake() {
  if (stocktakeFestival?.status!=="prepared") return new Map();
  return new Map((stocktakeFestival.items||[]).map(i=>[i.productId,festivalStagedQuantity(stocktakeFestival,i)]));
}
let stocktakeFestival=null;
function renderStocktake() {
  const body=$w("stocktakeRows"); if(!body) return;
  const saved=new Map((stocktakeRecord?.items||[]).map(i=>[i.productId,i]));
  const staged=stagedForStocktake();
  const applied=stocktakeRecord?.status==="applied";
  const applying=stocktakeRecord?.status==="applying";
  const rows=applied||applying ? stocktakeRecord.items : allProducts.map(p=>{
    const old=saved.get(p.id), prepared=old ? Number(old.stagedQty||0) : (staged.get(p.id)||0);
    const legacy=old ? !!old.legacyDeducted : stocktakeFestival?.status==="prepared" && stocktakeFestival.stockMode!=="included" && prepared>0;
    const total=old ? Number(old.bookQty) : Number(p.currentStock||0)+(legacy?prepared:0);
    return {productId:p.id,name:p.name,code:p.code,category:p.category,unit:p.unit,bookQty:total,
      stagedQty:prepared,legacyDeducted:legacy, warehouseActual:old?.warehouseActual??null,
      stagedActual:old?.stagedActual??(prepared?null:0),note:old?.note||""};
  });
  body.innerHTML=rows.map(i=>{
    const prepared=Number(i.stagedQty||0), book=Number(i.bookQty||0);
    const actual=i.stagedActual!=null && i.warehouseActual!=null ? Number(i.stagedActual)+Number(i.warehouseActual) : null;
    return `<tr data-id="${safe(i.productId)}" data-category="${safe(categoryLabel(i.category)||"未分類")}" data-name="${safe(i.name)}" data-code="${safe(i.code)}" data-stock="${book}"><td>${safe(i.code)}</td><td>${safe(i.name)}</td><td>${safe(categoryLabel(i.category))}</td><td>${prepared}</td><td>${book-prepared}</td><td>${book}</td><td><input class="staged-actual" type="number" min="0" step="1" value="${i.stagedActual??""}" ${applied||applying?"disabled":""}></td><td><input class="warehouse-actual" type="number" min="0" step="1" value="${i.warehouseActual??""}" ${applied||applying?"disabled":""}></td><td class="actual-total">${actual??"―"}</td><td class="difference">${actual===null?"―":actual-book}</td><td><input class="note" type="text" value="${safe(i.note)}" ${applied||applying?"disabled":""}></td></tr>`;
  }).join("");
  labelTableCells(body);
  body.querySelectorAll(".staged-actual,.warehouse-actual").forEach(input=>input.oninput=()=>{
    const row=input.closest("tr"), stage=row.querySelector(".staged-actual").value, warehouse=row.querySelector(".warehouse-actual").value;
    const actual=stage!=="" && warehouse!=="" && integer(stage) && integer(warehouse) ? Number(stage)+Number(warehouse):null;
    row.querySelector(".actual-total").textContent=actual??"―";
    row.querySelector(".difference").textContent=actual===null?"―":actual-Number(row.children[5].textContent);
  });
  $w("stocktakeStatus").textContent=`${stocktakeKey()} 棚卸し／翌月準備：${nextFestivalMonth(stocktakeKey())}　${applied?"確定済み":applying?`反映中 ${stocktakeRecord.appliedCount||0}/${stocktakeRecord.items.length}件`:stocktakeRecord?.bookRefreshed?"帳簿再読込・未保存":stocktakeRecord?"入力保存済み":"新規"}`;
  $w("stocktakeSaveBtn").disabled=applied||applying;
  $w("stocktakeRefreshBooksBtn").disabled=applied||applying;
  $w("stocktakeApplyBtn").disabled=applied;
  $w("stocktakeApplyBtn").textContent=applying?"反映を再開":"差異を在庫に反映";
  applyWorkTableView("stocktake");
}
async function loadStocktake() {
  const key=stocktakeKey(); if(!key) return showToast("棚卸日を選択してください");
  const target=nextFestivalMonth(key);
  try {
    const [record,plan]=await Promise.all([db.collection(STOCKTAKES).doc(key).get(),db.collection(FESTIVALS).doc(target).get()]);
    if(stocktakeKey()!==key) return;
    stocktakeRecord=record.exists?record.data():null;
    stocktakeFestival=plan.exists?plan.data():null;
    renderStocktake();
  } catch(err) { console.error(err); showToast("棚卸し表を開けませんでした"); }
}
function collectStocktake() {
  const previous=new Map((stocktakeRecord?.items||[]).map(i=>[i.productId,i]));
  const stage=stagedForStocktake();
  return [...$w("stocktakeRows").querySelectorAll("tr")].map(row=>{
    const id=row.dataset.id,p=allProducts.find(x=>x.id===id),old=previous.get(id);
    const warehouse=row.querySelector(".warehouse-actual").value, prepared=row.querySelector(".staged-actual").value;
    if(warehouse!==""&&!integer(warehouse) || prepared!==""&&!integer(prepared)) throw Error("実数は0以上の整数で入力してください");
    const stagedQty=old?Number(old.stagedQty||0):(stage.get(id)||0);
    const legacyDeducted=old?!!old.legacyDeducted:stocktakeFestival?.status==="prepared" && stocktakeFestival.stockMode!=="included" && stagedQty>0;
    return {productId:id,name:p?.name||old?.name||"",code:p?.code||old?.code||"",category:p?.category||old?.category||"",unit:p?.unit||old?.unit||"",
      bookQty:old?Number(old.bookQty):Number(p.currentStock||0)+(legacyDeducted?stagedQty:0),stagedQty,legacyDeducted,
      warehouseActual:warehouse===""?null:Number(warehouse),stagedActual:prepared===""?null:Number(prepared),note:row.querySelector(".note").value.trim()};
  });
}
async function saveStocktake() {
  if (!inventoryWritesAllowed()) return;
  if(!stocktakeKey()||stocktakeRecord?.status==="applied") return;
  try {
    const items=collectStocktake();
    const key=stocktakeKey(),ref=db.collection(STOCKTAKES).doc(key);
    await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const prior=await tx.get(ref);if(prior.exists&&["applying","applied"].includes(prior.data().status))throw Error("反映中・確定済みの棚卸し表は上書きできません");tx.set(ref,{date:key,festivalMonth:nextFestivalMonth(key),items,status:"draft",updatedBy:currentStaffName,updatedAt:stamp()});});
    if(stocktakeKey()===key){stocktakeRecord={items,status:"draft"};renderStocktake();}showToast("棚卸し表を保存しました");
  } catch(err) {console.error(err);showToast(err.message||"保存に失敗しました");}
}
async function applyStocktake() {
  if (!inventoryWritesAllowed()) return;
  const key=stocktakeKey();if(!key||stocktakeRecord?.status==="applied")return;
  const resuming=stocktakeRecord?.status==="applying";
  let items;
  try{items=resuming?stocktakeRecord.items:collectStocktake();}catch(err){return showToast(err.message);}
  if(!items.length||items.some(i=>i.warehouseActual===null||i.stagedActual===null))return showToast("倉庫と準備分の実数をすべて入力してください");
  if(!confirm(resuming?"途中から棚卸し反映を再開しますか？":`${items.length}件の棚卸しを在庫に反映します。確定後は編集できません。よろしいですか？`))return;
  const ref=db.collection(STOCKTAKES).doc(key),btn=$w("stocktakeApplyBtn");btn.disabled=true;
  try {
    if(!resuming){
      await db.runTransaction(async tx => {
    await requireNoActiveReset(tx);
        const prior=await tx.get(ref);if(prior.exists&&["applying","applied"].includes(prior.data().status))throw Error("既に反映が始まっています。表を開き直してください");
        tx.set(ref,{date:key,festivalMonth:nextFestivalMonth(key),items,status:"applying",appliedCount:0,startedBy:currentStaffName,startedAt:stamp()});
      });
      stocktakeRecord={items,status:"applying",appliedCount:0};renderStocktake();
    }
    let position=Number(stocktakeRecord.appliedCount||0);
    while(position<items.length){
      const expected=position,chunk=items.slice(position,position+100);
      await db.runTransaction(async tx => {
    await requireNoActiveReset(tx);
        const state=await tx.get(ref);
        if(!state.exists||state.data().status!=="applying"||state.data().appliedCount!==expected)throw Error("進捗が変わりました。表を開き直してください");
        const planDoc=await tx.get(db.collection(FESTIVALS).doc(nextFestivalMonth(key)));
        const plan=planDoc.exists&&planDoc.data().status==="prepared"?planDoc.data():null;
        const stage=new Map((plan?.items||[]).map(i=>[i.productId,festivalStagedQuantity(plan,i)]));
        if(chunk.some(i=>i.stagedQty!==(stage.get(i.productId)||0)||i.legacyDeducted!==(!!plan&&plan.stockMode!=="included"&&i.stagedQty>0)))throw Error("月始祭の準備状態が変わりました。確認してください");
        const docs=await Promise.all(chunk.map(i=>tx.get(db.collection(COLLECTION).doc(i.productId))));
        docs.forEach((doc,n)=>{const i=chunk[n],adjusted=i.warehouseActual+i.stagedActual-(i.legacyDeducted?i.stagedQty:0);
          if(!doc.exists||Number(doc.data().currentStock||0)!==i.bookQty-(i.legacyDeducted?i.stagedQty:0)||adjusted<Number(doc.data().reservedStock||0))throw Error(`在庫または準備分を確認してください：${i.name}`);
        });
        chunk.forEach((i,n)=>{const total=i.warehouseActual+i.stagedActual,diff=total-i.bookQty;if(!diff)return;
          tx.update(docs[n].ref,{currentStock:total-(i.legacyDeducted?i.stagedQty:0),...inventoryStockAudit(docs[n].data().currentStock??0,total-(i.legacyDeducted?i.stagedQty:0))});
          tx.set(db.collection(MOVEMENTS_COLLECTION).doc(),{productId:i.productId,productName:i.name,unit:i.unit,type:diff>0?"in":"out",qty:Math.abs(diff),note:`棚卸し ${key}：${i.note||"差異調整"}`,staff:currentStaffName,createdAt:stamp()});
        });
        tx.update(ref,{appliedCount:expected+chunk.length,updatedAt:stamp()});
      });
      position+=chunk.length;stocktakeRecord.appliedCount=position;
      $w("stocktakeStatus").textContent=`在庫反映中：${position}/${items.length}件`;
    }
    await db.runTransaction(async tx => {
    await requireNoActiveReset(tx);const state=await tx.get(ref);if(!state.exists||state.data().status!=="applying"||state.data().appliedCount!==items.length)throw Error("進捗が変わりました");tx.update(ref,{status:"applied",appliedBy:currentStaffName,appliedAt:stamp()});});
    stocktakeRecord={items,status:"applied",appliedCount:items.length};renderStocktake();showToast("棚卸しの合計実数を在庫に反映しました");
  }catch(err){console.error(err);showToast(`${err.message||"反映に失敗しました"}。途中の場合は再開できます`);}
  finally{btn.disabled=stocktakeRecord?.status==="applied";}
}
// 月始祭 v2：予定は在庫外、実際準備完了時に減算、良品戻りだけを精算時に加算。
const FESTIVAL_COMPLETED_MODE="completed-deducted";
const festivalFields=["completedQty","directQty","returnedQty","ngQty"];
function inventoryStockQuantity(value,label="現在庫") {
  if(value==null||typeof value==="boolean"||typeof value==="string"&&!value.trim()||!Number.isSafeInteger(Number(value)))throw Error(label+"は整数で入力してください");
  return Number(value);
}
function festivalIsNew(record) {return record?.festivalVersion===2;}
function festivalStagedQuantity(record,item) {return festivalIsItemMode(record)?festivalPostedQty(record,item):Number(festivalIsNew(record)?item.completedQty||0:item.qty||0);}
function festivalStable(value) {return Array.isArray(value)?value.map(festivalStable):value&&typeof value==="object"?Object.fromEntries(Object.keys(value).sort().map(k=>[k,festivalStable(value[k])])):value;}
function festivalState(record) {return JSON.stringify(festivalStable(record?[record.status||"draft",record.stockMode||"included",record.festivalVersion||0,record.revision||0,record.items||[],record.excelImports||[],record.preparationMode||""]:null));}
function festivalLegacySnapshot(record) {return record?.legacySnapshot||(!record||festivalIsNew(record)?null:{status:record.status||"draft",stockMode:record.stockMode||"deducted",items:record.items||[]});}
function festivalNumbers(i) {
  const qty=Number(i.qty||0),completed=Number(i.completedQty||0),direct=Number(i.directQty||0),returned=Number(i.returnedQty||0),ng=Number(i.ngQty||0);
  return {qty,completed,direct,returned,ng,sold:completed+direct-returned-ng,consumed:completed-returned};
}
function festivalLegacyNumbers(i) {
  return Number(i.qty||0)+Number(i.extraQty||0)+Number(i.directQty||0)-Number(i.returnedQty||0)-Number(i.damagedQty||0)-Number(i.sampleQty||0);
}
function validateFestivalItems(items) {
  if(!Array.isArray(items)||items.length>245)throw Error("1か月245商品までです");
  const ids=new Set();
  return items.map(i=>{
    if(typeof i.productId!=="string"||!i.productId||i.productId.includes("/")||ids.has(i.productId))throw Error("商品明細が不正または重複しています");ids.add(i.productId);
    const out={productId:i.productId,name:String(i.name||""),code:String(i.code||""),category:String(i.category||""),unit:String(i.unit||"個")};
    for(const f of ["qty",...festivalFields,"price"])out[f]=inventoryQuantity(i[f]??0,"数量と単価");
    const n=festivalNumbers(out);
    if(!Number.isSafeInteger(n.sold)||n.returned+n.ng>n.completed||n.sold<0)throw Error(out.name+"：良品戻り数＋戻りNG品数は実際準備完了数以下にしてください");
    return out;
  });
}
async function commitFestivalMonthlyAction(month,action,input,expectedState) {
  if(!inventoryWritesAllowed())throw Error("現在は更新できません");
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!["save","prepare","cancel","settle"].includes(action))throw Error("対象月・操作を確認してください");
  const entered=action==="cancel"?null:validateFestivalItems(input),ref=db.collection(FESTIVALS).doc(month);
  return db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);
    const doc=await tx.get(ref),prior=doc.exists?doc.data():null;
    if(festivalState(prior)!==expectedState)throw Error("月始祭データが変更されています。この月を開き直して確認してください");
    if(festivalIsItemMode(prior))throw Error("品目別準備は各行の登録・訂正ボタンを使ってください");
    const status=prior?.status||"draft",modern=festivalIsNew(prior),mode=prior?.stockMode||"deducted";
    if(modern&&mode!==FESTIVAL_COMPLETED_MODE)throw Error("月始祭の在庫方式が一致しません。記録を確認してください");
    if(status==="settled")throw Error("精算済みです。再度反映できません");
    if(!["draft","prepared"].includes(status))throw Error("準備状態を確認してください");
    if(action==="settle"&&(!modern||status!=="prepared"))throw Error("実際準備完了数を新方式で確定してください");
    if(action==="cancel"&&status!=="prepared")throw Error("準備完了が確定されていません");
    if(action==="prepare"&&modern&&status!=="draft")throw Error("既に準備完了を確定しています");
    if(action==="save"&&!modern&&status==="prepared")throw Error("旧準備の実際完了数を入力し、新方式へ切り替えて確定してください");
    if(action==="prepare"&&!entered.some(i=>i.completedQty||i.directQty))throw Error("実際準備完了数を入力してください");
    const previous=new Map((prior?.items||[]).map(i=>[i.productId,i]));
    let items=action==="cancel"?validateFestivalItems((prior.items||[]).map(i=>({...festivalViewItem(i,prior),returnedQty:0,ngQty:0}))):entered;
    if(modern&&status==="prepared"&&action!=="cancel"){
      if(items.length!==previous.size||items.some(i=>!previous.has(i.productId)||i.qty!==Number(previous.get(i.productId).qty||0)||i.completedQty!==Number(previous.get(i.productId).completedQty||0)))throw Error("確定済みの予定数・準備完了数は変更できません。必要な場合は準備完了を取り消してください");
    }
    // When migrating an old prepared month, every old product must remain for reservation reconciliation.
    if(!modern&&status==="prepared"&&action==="prepare"&&[...previous.keys()].some(id=>!items.some(i=>i.productId===id)))throw Error("旧準備の商品が不足しています。この月を開き直してください");
    const docs=await Promise.all(items.map(i=>tx.get(db.collection(COLLECTION).doc(i.productId))));
    const deltas=items.map((i,n)=>{
      const d=docs[n];if(!d.exists)throw Error("商品が削除されています："+i.name);
      const p=d.data(),old=previous.get(i.productId),stock=inventoryStockQuantity(p.currentStock??0),reserved=inventoryQuantity(p.reservedStock??0,"準備確保数");
      let delta=0,release=0;
      if(action==="prepare"){
        delta=-i.completedQty;
        if(!modern&&status==="prepared"&&old){
          if(mode==="included")release=Number(old.qty||0);
          else if(mode==="deducted")delta+=Number(old.qty||0);
          else throw Error("旧準備の在庫方式を確認してください");
        }
      }else if(action==="cancel"){
        if(modern)delta=i.completedQty;
        else if(mode==="included")release=Number(old.qty||0);
        else if(mode==="deducted")delta=Number(old.qty||0);
        else throw Error("旧準備の在庫方式を確認してください");
      }else if(action==="settle")delta=i.returnedQty;
      if(reserved<release)throw Error("旧準備の確保数が一致しません："+i.name);
      const next=stock+delta;if(!Number.isSafeInteger(next))throw Error("数量が大きすぎます");
      return {delta,next,release,reserved};
    });
    const revision=Number(prior?.revision||0)+1;if(!Number.isSafeInteger(revision))throw Error("記録の版を確認してください");
    deltas.forEach(({delta,next,release,reserved},n)=>{
      if(delta||release)tx.update(docs[n].ref,{...(delta?{currentStock:next,...inventoryStockAudit(docs[n].data().currentStock??0,next)}:{}),...(release?{reservedStock:reserved-release}:{})});
      if(delta){const i=items[n];tx.set(db.collection(MOVEMENTS_COLLECTION).doc(`festival-${month}-${revision}-${n}`),{productId:i.productId,productName:i.name,unit:i.unit,type:delta>0?"in":"out",qty:Math.abs(delta),note:`月始祭 ${month} ${action==="prepare"?"実際準備完了（旧方式切替時は差分）":action==="cancel"?"準備完了取消":"再販売可能な良品戻り"}`,sourceFestival:month,festivalRevision:revision,staff:currentStaffName,createdAt:stamp()});}
    });
    const result={...(prior||{}),month,festivalVersion:2,stockMode:FESTIVAL_COMPLETED_MODE,revision,items,status:action==="prepare"?"prepared":action==="settle"?"settled":action==="cancel"?"draft":status,updatedBy:currentStaffName,updatedAt:stamp()};
    const legacy=festivalLegacySnapshot(prior);if(legacy)result.legacySnapshot=legacy;
    if(action==="prepare"){result.preparedAt=stamp();result.preparedBy=currentStaffName;}
    if(action==="settle"){result.settledAt=stamp();result.settledBy=currentStaffName;}
    tx.set(ref,result);return result;
  });
}

const FESTIVAL_ITEM_MODE="per-item-v1";
function festivalIsItemMode(record){return record?.preparationMode===FESTIVAL_ITEM_MODE;}
function festivalPostedQty(record,item){
  if(festivalIsItemMode(record))return inventoryQuantity(item.postedQty??0,"在庫反映済み数量");
  return festivalIsNew(record)&&["prepared","settled"].includes(record?.status)?inventoryQuantity(item.completedQty??0,"在庫反映済み数量"):0;
}
function festivalViewItem(item,record){
  const posted=festivalPostedQty(record,item),pending=festivalIsItemMode(record)?Number(item.pendingQty||0):festivalIsNew(record)&&record?.status==="draft"?Number(item.completedQty||0):0;
  return {productId:item.productId,name:item.name||item.productName||"",code:item.code||"",category:item.category||"",unit:item.unit||"個",price:Number(item.price||0),qty:Number(item.qty||0),completedQty:posted,postedQty:posted,pendingQty:pending,directQty:Number(item.directQty||0),returnedQty:festivalIsNew(record)?Number(item.returnedQty||0):0,ngQty:festivalIsNew(record)?Number(item.ngQty||0):0,lineRevision:Number(item.lineRevision||0)};
}
function festivalLineState(record,id){
  const raw=(record?.items||[]).find(i=>i.productId===id);if(!raw)return "null";
  const i=festivalViewItem(raw,record);return JSON.stringify(festivalStable([i.productId,i.qty,i.postedQty,i.directQty,i.returnedQty,i.ngQty,i.price,i.lineRevision]));
}
function validateFestivalBatchItems(items){
  const checked=validateFestivalItems(items);
  return checked.map((i,n)=>({...i,postedQty:i.completedQty,pendingQty:inventoryQuantity(items[n].pendingQty??0,"今回準備数"),lineRevision:inventoryQuantity(items[n].lineRevision??0,"品目の版")}));
}
function festivalBatchMonthStatus(items){return items.some(i=>i.postedQty>0)?"prepared":"draft";}
function festivalBatchRecord(prior,month,items){
  const result={...(prior||{}),month,festivalVersion:2,preparationMode:FESTIVAL_ITEM_MODE,stockMode:FESTIVAL_COMPLETED_MODE,revision:Number(prior?.revision||0)+1,items,status:festivalBatchMonthStatus(items),updatedAt:stamp(),updatedBy:currentStaffName};
  if(!Number.isSafeInteger(result.revision))throw Error("記録の版を確認してください");
  const legacy=festivalLegacySnapshot(prior);if(legacy)result.legacySnapshot=legacy;return result;
}
function festivalRequireEditable(prior){
  if(prior?.status==="settled")throw Error("精算済みの月には準備登録・訂正できません");
  if(prior?.status&&!["draft","prepared"].includes(prior.status))throw Error("この月の準備状態を確認してください");
  if(!festivalIsNew(prior)&&prior?.status==="prepared")throw Error("先に旧準備を新方式へ切り替えてください");
  if(festivalIsNew(prior)&&prior.stockMode!==FESTIVAL_COMPLETED_MODE)throw Error("在庫方式が一致しません");
}
async function commitFestivalAction(month,action,input,expectedState){
  if(action==="prepare"||action==="cancel")return commitFestivalMonthlyAction(month,action,input,expectedState);
  if(!inventoryWritesAllowed())throw Error("現在は更新できません");
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!["save","settle"].includes(action))throw Error("対象月・操作を確認してください");
  const entered=validateFestivalBatchItems(input),ref=db.collection(FESTIVALS).doc(month);
  return db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);const doc=await tx.get(ref),prior=doc.exists?doc.data():null;
    if(festivalState(prior)!==expectedState)throw Error("月始祭データが変更されています。入力値を控えてこの月を開き直してください");
    festivalRequireEditable(prior);
    const previous=new Map((prior?.items||[]).map(i=>[i.productId,festivalViewItem(i,prior)]));
    for(const old of previous.values())if(old.postedQty&&!entered.some(i=>i.productId===old.productId))throw Error("在庫反映済みの商品を削除できません");
    const items=entered.map(i=>{
      const old=previous.get(i.productId),posted=old?.postedQty||0;
      if(i.completedQty!==posted)throw Error("累計完了数は直接変更できません。品目ごとの登録・訂正ボタンを使ってください");
      const changed=!old||["qty","directQty","returnedQty","ngQty","price"].some(f=>i[f]!==old[f]);
      return {...i,postedQty:posted,completedQty:posted,lineRevision:(old?.lineRevision||0)+(changed?1:0)};
    });
    if(action==="settle"){
      if(items.some(i=>i.pendingQty>0))throw Error("未登録の今回準備数があります。登録するか0にしてから精算してください");
      if(!items.some(i=>i.postedQty||i.directQty))throw Error("準備完了の登録がありません");
    }
    const products=await Promise.all(items.map(i=>tx.get(db.collection(COLLECTION).doc(i.productId))));
    products.forEach((p,n)=>{if(!p.exists)throw Error("商品が削除されています："+items[n].name);});
    const result=festivalBatchRecord(prior,month,items);
    if(action==="settle"){
      items.forEach((i,n)=>{if(!i.returnedQty)return;const next=inventoryStockQuantity(products[n].data().currentStock??0)+i.returnedQty;if(!Number.isSafeInteger(next))throw Error("数量が大きすぎます");tx.update(products[n].ref,{currentStock:next,...inventoryStockAudit(products[n].data().currentStock??0,next)});tx.set(db.collection(MOVEMENTS_COLLECTION).doc(`festival-${month}-${result.revision}-${n}`),{productId:i.productId,productName:i.name,unit:i.unit,type:"in",qty:i.returnedQty,note:`月始祭 ${month} 再販売可能な良品戻り`,sourceFestival:month,festivalRevision:result.revision,staff:currentStaffName,createdAt:stamp()});});
      result.status="settled";result.settledAt=stamp();result.settledBy=currentStaffName;
    }
    tx.set(ref,result);return result;
  });
}
async function commitFestivalBatch(input){
  if(!inventoryWritesAllowed())throw Error("現在は更新できません");
  const {month,productId,action,token,expectedLine}=input,qty=inventoryQuantity(input.qty,"今回の登録数");
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||typeof productId!=="string"||!productId||productId.includes("/")||!["add","undo"].includes(action)||!qty||!/^[A-Za-z0-9_-]{8,80}$/.test(token))throw Error("対象月・商品・数量を確認してください");
  const requestState=JSON.stringify(festivalStable([month,productId,action,qty,input.item]));
  const ref=db.collection(FESTIVALS).doc(month),event=db.collection(MOVEMENTS_COLLECTION).doc("festival-batch-"+token);
  return db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);const [doc,receipt]=await Promise.all([tx.get(ref),tx.get(event)]),prior=doc.exists?doc.data():null;
    if(receipt.exists){if(receipt.data().batchRequestState!==requestState)throw Error("同じ登録番号の内容が一致しません");if(!prior)throw Error("登録済みですが月の記録がありません。確認してください");return prior;}
    festivalRequireEditable(prior);
    if(festivalLineState(prior,productId)!==expectedLine)throw Error("この商品の完了数・予定数が変更されています。入力値を控えてこの月を開き直してください");
    const product=await tx.get(db.collection(COLLECTION).doc(productId));if(!product.exists)throw Error("商品が削除されています");
    const items=(prior?.items||[]).map(i=>festivalViewItem(i,prior)),index=items.findIndex(i=>i.productId===productId),old=index<0?null:items[index],posted=old?.postedQty||0;
    const nextPosted=posted+(action==="add"?qty:-qty);if(!Number.isSafeInteger(nextPosted)||nextPosted<0)throw Error("取消数が在庫反映済みの完了数を超えています");
    const edited=action==="add"?input.item:old;if(!edited)throw Error("取消対象がありません");
    const raw={...edited,productId,name:product.data().name||edited.name||"",code:String(product.data().code||""),category:categoryLabel(product.data().category),unit:product.data().unit||"個",completedQty:nextPosted,postedQty:nextPosted,pendingQty:0,lineRevision:(old?.lineRevision||0)+1};
    const target=validateFestivalBatchItems([raw])[0];if(index<0)items.push(target);else items[index]=target;
    if(items.length>245)throw Error("1か月245商品までです");
    const stock=inventoryStockQuantity(product.data().currentStock??0),delta=action==="add"?-qty:qty,next=stock+delta;if(!Number.isSafeInteger(next))throw Error("数量が大きすぎます");
    const result=festivalBatchRecord(prior,month,items);result.lastBatchAt=stamp();result.lastBatchBy=currentStaffName;
    tx.update(product.ref,{currentStock:next,...inventoryStockAudit(stock,next)});
    tx.set(event,{kind:"festival-prepare-batch-v1",batchToken:token,batchRequestState:requestState,sourceFestival:month,productId,productName:target.name,code:target.code,unit:target.unit,type:delta>0?"in":"out",qty,note:`月始祭 ${month} 品目別準備${action==="add"?"完了追加":"完了取消"} ${qty}${target.unit}（累計 ${nextPosted}${target.unit}）`,completedBefore:posted,completedAfter:nextPosted,lineRevision:target.lineRevision,staff:currentStaffName,createdAt:stamp()});
    tx.set(ref,result);return result;
  });
}

function renderFestivalLegacy(record) {
  const node=$w("festivalLegacyRecord");if(!node)return;
  const legacy=festivalLegacySnapshot(record);node.hidden=!legacy;
  if(!legacy){node.innerHTML="";return;}
  node.innerHTML='<summary>旧方式の記録（参照用・新項目へ自動転記しません）</summary><pre style="white-space:pre-wrap;">'+safe((legacy.items||[]).map(i=>`${i.code||""} ${i.name||""}：旧準備 ${i.qty||0}／旧追加 ${i.extraQty||0}／旧戻り ${i.returnedQty||0}／旧乱丁 ${i.damagedQty||0}／旧見本 ${i.sampleQty||0}`).join("\n"))+'</pre>';
}

let festivalActionBusy=false;
let festivalFormBaseline=new Map();
const festivalBatchRequests=new Map();
const festivalEditableFields=["qty","batchQty","returnedQty","ngQty","price"];
function festivalProgress(planned,posted){
  if(!posted)return {label:planned?"準備待ち":"予定未設定",tone:"none",remaining:planned};
  if(!planned)return {label:"準備済み（予定未設定）",tone:"over",remaining:0};
  if(posted<planned)return {label:"準備中",tone:"partial",remaining:planned-posted};
  return {label:posted===planned?"準備完了":"準備完了（予定超過）",tone:posted===planned?"done":"over",remaining:0};
}
function festivalCaptureInputs(){return new Map([...$w("festivalRows").querySelectorAll("tr")].map(row=>[row.dataset.id,Object.fromEntries(festivalEditableFields.map(f=>[f,row.querySelector("."+f)?.value??""]))]));}
function festivalCaptureDirty(){
  const dirty=new Map();for(const [id,values] of festivalCaptureInputs()){
    const baseline=festivalFormBaseline.get(id)||{},changed=Object.fromEntries(Object.entries(values).filter(([f,v])=>v!==baseline[f]));if(Object.keys(changed).length)dirty.set(id,changed);
  }return dirty;
}
function festivalRestoreDirty(dirty,skipProduct=null){
  for(const row of $w("festivalRows").querySelectorAll("tr")){
    if(row.dataset.id===skipProduct)continue;
    for(const [f,v] of Object.entries(dirty.get(row.dataset.id)||{})){const input=row.querySelector("."+f);if(input&&!input.readOnly&&input.dataset.lock!=="1")input.value=v;}
    updateFestivalRow(row);
  }renderFestivalPrepared();renderFestivalStockNotice();
}
function updateFestivalRow(row){
  const value=f=>Number(row.querySelector("."+f)?.value||0),i={qty:value("qty"),completedQty:value("completedQty"),directQty:value("directQty"),returnedQty:value("returnedQty"),ngQty:value("ngQty")},n=festivalNumbers(i),p=festivalProgress(i.qty,i.completedQty);
  const state=row.querySelector(".festival-line-state"),remaining=row.querySelector(".festival-remaining");
  if(state){state.textContent=p.label;state.className="festival-line-state festival-progress-"+p.tone;}
  if(remaining)remaining.textContent=String(p.remaining);
  row.querySelector(".soldQty").textContent=n.sold;row.querySelector(".salesAmount").textContent=(n.sold*value("price")).toLocaleString();
}
function renderFestivalPrepared(){
  const target=$w("festivalPreparedRows"),body=$w("festivalRows");if(!target||!body)return;
  const rows=[...body.querySelectorAll("tr")].filter(r=>r.style.display!=="none"&&Number(r.querySelector(".completedQty")?.value)>0),legacy=!festivalIsNew(festivalRecord)&&festivalRecord?.status==="prepared";
  target.innerHTML=rows.map(r=>{const p=allProducts.find(p=>p.id===r.dataset.id)||(festivalRecord?.items||[]).find(i=>i.productId===r.dataset.id);const q=Number(r.querySelector(".completedQty").value),planned=Number(r.querySelector(".qty").value),state=festivalProgress(planned,q);return `<tr><td>${safe(r.dataset.code)}</td><td>${safe(r.dataset.name)}</td><td>${safe(r.dataset.category)}</td><td>${q}</td><td>${safe(p?.unit||"個")}</td><td>${safe(legacy?"旧方式・切替未確定":state.label+"／在庫反映済み")}</td></tr>`;}).join("");
  $w("festivalPreparedCount").textContent=`${legacy?"切替前の入力値":"在庫反映済みの累計完了数"}がある商品：${rows.length}件（ジャンル・検索条件を反映）${festivalRecord?.status==="settled"?"／精算済み":""}`;
  $w("festivalPreparedPrintBtn").disabled=!rows.length;
}
function renderFestivalStockNotice(){
  const node=$w("festivalStockNotice"),body=$w("festivalRows");if(!node||!body)return;
  if(festivalActionBusy){node.textContent="登録・在庫反映の処理中です。完了表示をお待ちください。";return;}
  if(festivalRecord?.status==="settled"){node.textContent="精算済みです。準備追加・訂正・良品戻りの再反映はできません。";return;}
  const shortage=[];for(const row of body.querySelectorAll("tr")){
    const p=allProducts.find(p=>p.id===row.dataset.id);if(!p)continue;
    const batch=Number(row.querySelector(".batchQty")?.value||0),stock=Number(p.currentStock||0);if(!Number.isSafeInteger(batch)||batch<0)continue;
    if(stock-batch<0)shortage.push(`${p.code||""} ${p.name}：今回分 ${batch}${p.unit||"個"} 登録後の在庫 ${stock-batch}`);
  }
  node.textContent="「今回準備数」は追加する数量です。累計ではありません。入力保存だけでは在庫は動かず、各行の「この数量を準備完了」で今回分だけ減らします。"+(shortage.length?"\n在庫不足でも登録できます。マイナス残高を確認してください。\n"+shortage.join("\n"):"");
}
function renderFestival(){
  const body=$w("festivalRows");if(!body)return;
  const record=festivalRecord,status=record?.status||"draft",settled=status==="settled",legacy=!festivalIsNew(record)&&status==="prepared",oldSettled=settled&&!festivalIsNew(record),saved=new Map((record?.items||[]).map(i=>[i.productId,i]));
  const source=legacy||settled?record.items:allProducts.map(p=>({productId:p.id,name:p.name,code:p.code,category:p.category,unit:p.unit,price:Number(p.price||0),...saved.get(p.id)}));
  if(!legacy&&!settled)for(const raw of saved.values())if(!source.some(i=>i.productId===raw.productId))source.push(raw);
  body.innerHTML=source.map(raw=>{
    const i=festivalViewItem(raw,record),p=allProducts.find(p=>p.id===i.productId),stock=Number(p?.currentStock||0),progress=festivalProgress(i.qty,i.postedQty),n=festivalNumbers(i);
    const field=(name,v,lock=false,readOnly=false)=>`<input class="${name}" type="number" min="0" step="1" value="${v}" data-lock="${settled||lock?"1":"0"}" ${settled||lock?"disabled":""} ${readOnly?"readonly":""}>`;
    return `<tr data-id="${safe(i.productId)}" data-code="${safe(i.code)}" data-name="${safe(i.name)}" data-category="${safe(categoryLabel(p?.category||i.category)||"未分類")}" data-stock="${stock}"><td>${safe(i.code)}</td><td>${safe(i.name)}<input type="hidden" class="directQty" value="${i.directQty}"></td><td>${p?stock:"―"}</td><td class="festival-incoming" title="予定日：${safe(incomingDateText(i.productId))}">${safe(incomingQtyText(i.productId))}<br>${safe(incomingDateText(i.productId))}</td><td>${field("qty",i.qty,legacy)}</td><td>${oldSettled?"―":field("completedQty",legacy?0:i.postedQty,false,!legacy)}</td><td class="festival-remaining">${progress.remaining}</td><td>${field("batchQty",legacy?0:i.pendingQty,legacy)}<button type="button" class="btn-secondary-inline festival-line-add" data-product="${safe(i.productId)}" ${settled||legacy?"disabled":""}>この数量を準備完了</button><button type="button" class="btn-secondary-inline festival-line-undo" data-product="${safe(i.productId)}" ${settled||legacy||!i.postedQty?"disabled":""}>完了数を訂正（減らす）</button></td><td><span class="festival-line-state festival-progress-${progress.tone}">${safe(legacy?"旧方式・切替待ち":progress.label)}</span></td><td>${oldSettled?"―":field("returnedQty",i.returnedQty)}</td><td>${oldSettled?"―":field("ngQty",i.ngQty)}</td><td class="soldQty">${oldSettled?festivalLegacyNumbers(raw):n.sold}</td><td>${field("price",i.price)}</td><td class="salesAmount">${((oldSettled?festivalLegacyNumbers(raw):n.sold)*i.price).toLocaleString()}</td></tr>`;
  }).join("");
  labelTableCells(body);
  body.querySelectorAll("input").forEach(input=>input.oninput=()=>{updateFestivalRow(input.closest("tr"));renderFestivalPrepared();renderFestivalStockNotice();});
  body.querySelectorAll(".festival-line-add").forEach(b=>b.onclick=()=>runFestivalBatch(b.dataset.product,"add"));
  body.querySelectorAll(".festival-line-undo").forEach(b=>b.onclick=()=>runFestivalBatch(b.dataset.product,"undo"));
  festivalFormBaseline=festivalCaptureInputs();updateFestivalControls();renderFestivalLegacy(record);applyWorkTableView("festival");renderFestivalStockNotice();
}
function updateFestivalControls(){
  const record=festivalRecord,status=record?.status||"draft",settled=status==="settled",legacy=!festivalIsNew(record)&&status==="prepared",items=record?.items||[],posted=items.reduce((n,i)=>n+festivalPostedQty(record,i),0);
  $w("festivalStatus").textContent=settled?"月始祭精算済み：良品戻り加算済み":legacy?"旧準備済みです。累計完了数欄に実際の数量を入力し、新方式へ切り替えてください。":`品目ごとに準備登録できます。在庫反映済みの累計：${posted}点。未準備の品目は引き続き入力できます。`;
  for(const id of ["festivalCommitBtn","festivalReturnBtn","festivalCopyPlanBtn"])$w(id).style.display=legacy?"":"none";
  $w("festivalCommitBtn").textContent="新方式へ切替・実際準備完了を確定";$w("festivalReturnBtn").textContent="旧準備を取り消す";
  $w("festivalCommitBtn").disabled=festivalActionBusy||!legacy;$w("festivalReturnBtn").disabled=festivalActionBusy||!legacy;$w("festivalCopyPlanBtn").disabled=festivalActionBusy||!legacy;
  $w("festivalSaveBtn").disabled=festivalActionBusy||settled||legacy;$w("festivalSettleBtn").disabled=festivalActionBusy||settled||legacy||!items.some(i=>festivalPostedQty(record,i)||Number(i.directQty||0));
  $w("festivalSettleBtn").textContent="月始祭を精算・良品戻りを在庫へ加算";
  $w("festivalMonth").disabled=festivalActionBusy;$w("festivalLoadBtn").disabled=festivalActionBusy;
  for(const row of $w("festivalRows").querySelectorAll("tr")){
    row.querySelectorAll("input").forEach(e=>e.disabled=festivalActionBusy||e.dataset.lock==="1");
    const add=row.querySelector(".festival-line-add"),undo=row.querySelector(".festival-line-undo");if(add)add.disabled=festivalActionBusy||settled||legacy;if(undo)undo.disabled=festivalActionBusy||settled||legacy||!Number(row.querySelector(".completedQty")?.value||0);
  }
}
function refreshFestivalStockDisplay(){
  const body=$w("festivalRows");if(!body)return;const rows=[...body.querySelectorAll("tr")];if(!rows.length){renderFestival();return;}
  rows.forEach(row=>{const p=allProducts.find(p=>p.id===row.dataset.id);if(p){row.dataset.stock=String(Number(p.currentStock||0));if(row.children[2])row.children[2].textContent=String(Number(p.currentStock||0));}});renderFestivalStockNotice();
}
async function loadFestival(){
  if(festivalActionBusy)return;const month=festivalKey();if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return showToast("対象月を選択してください");
  try{const doc=await db.collection(FESTIVALS).doc(month).get({source:"server"});if(festivalKey()!==month)return;festivalRecord=doc.exists?doc.data():null;renderFestival();}catch(e){showToast(e.message||"この月を開けませんでした");}
}
function festivalReadRow(row){
  const p=allProducts.find(p=>p.id===row.dataset.id)||(festivalRecord?.items||[]).find(i=>i.productId===row.dataset.id),item={productId:row.dataset.id,name:p?.name||"",code:p?.code||"",category:p?.category||"",unit:p?.unit||"個"};
  for(const f of ["qty","completedQty","directQty","returnedQty","ngQty","price"]){const raw=row.querySelector("."+f)?.value;if(raw===undefined||raw==="")throw Error("数量と単価は0以上の整数で入力してください");item[f]=inventoryQuantity(raw,"数量と単価");}
  item.pendingQty=inventoryQuantity(row.querySelector(".batchQty")?.value??0,"今回準備数");return item;
}
function collectFestival(){return validateFestivalBatchItems([...$w("festivalRows").querySelectorAll("tr")].map(festivalReadRow).filter(i=>i.qty||i.completedQty||i.pendingQty||i.directQty||i.returnedQty||i.ngQty));}
function copyFestivalPlan(){
  if(festivalActionBusy||festivalIsNew(festivalRecord)||festivalRecord?.status!=="prepared")return;
  if(!confirm("旧準備の予定数を累計完了数欄へコピーします。実際の数量に修正してから切替を確定してください。"))return;
  for(const row of $w("festivalRows").querySelectorAll("tr")){const target=row.querySelector(".completedQty");if(target){target.value=row.querySelector(".qty").value;updateFestivalRow(row);}}renderFestivalPrepared();renderFestivalStockNotice();
}
async function runFestivalAction(action){
  if(festivalActionBusy||!inventoryWritesAllowed())return;const month=festivalKey();let items;
  try{items=action==="cancel"?null:collectFestival();}catch(e){return showToast(e.message);}
  if(action==="settle"&&items.some(i=>i.pendingQty))return showToast("未登録の今回準備数があります。登録するか0にしてから精算してください");
  const remaining=items?.reduce((n,i)=>n+Math.max(0,i.qty-i.completedQty),0)||0;
  const question=action==="prepare"?`${month}の旧準備を新方式へ切り替え、実際完了分を差分反映します。よろしいですか？`:action==="cancel"?`${month}の旧準備を取り消します。よろしいですか？`:action==="settle"?`${month}を精算します。良品戻り合計 ${items.reduce((n,i)=>n+i.returnedQty,0)}点だけを在庫へ戻します。${remaining?`予定に対し未準備 ${remaining}点があります。精算後は追加登録できません。`:""} よろしいですか？`:null;
  if(question&&!confirm(question))return;const expected=festivalState(festivalRecord);festivalActionBusy=true;let succeeded=false;updateFestivalControls();
  try{const record=await commitFestivalAction(month,action,items,expected);if(festivalKey()===month){festivalRecord=record;succeeded=true;}showToast(action==="settle"?"良品戻りを加算して精算しました":action==="save"?"入力を保存しました。在庫は変わりません":"旧準備を更新しました");}
  catch(e){showToast(e.message||"処理結果を確認できません。入力値を控えてこの月を開き直してください");}
  finally{festivalActionBusy=false;if(succeeded)renderFestival();else{updateFestivalControls();renderFestivalPrepared();renderFestivalStockNotice();}}
}
function festivalBatchToken(){return typeof crypto.randomUUID==="function"?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16))).map(n=>n.toString(16).padStart(2,"0")).join("");}
async function runFestivalBatch(productId,action){
  if(festivalActionBusy||!inventoryWritesAllowed())return;const month=festivalKey(),row=[...$w("festivalRows").querySelectorAll("tr")].find(r=>r.dataset.id===productId);if(!row)return;
  let item,qty;try{item=festivalReadRow(row);if(action==="add")qty=item.pendingQty;else{const raw=prompt(`在庫反映済み累計 ${item.completedQty}${item.unit} のうち、何個を取り消して在庫へ戻しますか？`,"1");if(raw===null)return;qty=inventoryQuantity(raw,"取消数");}if(!qty)throw Error("今回の数量は1以上にしてください");}catch(e){return showToast(e.message);}
  const posted=festivalPostedQty(festivalRecord,(festivalRecord?.items||[]).find(i=>i.productId===productId)||{}),after=posted+(action==="add"?qty:-qty);
  if(action==="undo"&&(after<0||after<item.returnedQty+item.ngQty))return showToast("取消後の累計が良品戻り＋NG品数を下回ります。取消数と戻り数を確認してください");
  if(!confirm(`${item.name}\n${action==="add"?"今回準備完了として登録":"完了登録を取り消す"}：${qty}${item.unit}\n累計：${posted} → ${after}${item.unit}\n在庫は${qty}${item.unit}${action==="add"?"減ります":"戻ります"}。${action==="add"&&after>item.qty?"予定数を超えています。":""}よろしいですか？`))return;
  const expectedLine=festivalLineState(festivalRecord,productId),signature=JSON.stringify(festivalStable([month,productId,action,qty,item,expectedLine])),key=month+":"+productId;
  let request=festivalBatchRequests.get(key);if(!request||request.signature!==signature){request={signature,input:{month,productId,action,qty,item,expectedLine,token:festivalBatchToken()}};festivalBatchRequests.set(key,request);}
  const dirty=festivalCaptureDirty();festivalActionBusy=true;updateFestivalControls();let succeeded=false;
  try{const record=await commitFestivalBatch(request.input);if(festivalKey()===month){festivalRecord=record;succeeded=true;}festivalBatchRequests.delete(key);showToast(`${item.name}：今回 ${qty}${item.unit}を${action==="add"?"登録":"取消"}しました`);}
  catch(e){showToast((e.message||"処理できませんでした")+"。同じ入力での再実行は二重に減算しません。状態が不明なら入力値を控えてこの月を開き直してください");}
  finally{festivalActionBusy=false;if(succeeded){renderFestival();festivalRestoreDirty(dirty,action==="add"?productId:null);}else{updateFestivalControls();renderFestivalPrepared();renderFestivalStockNotice();}}
}
async function saveFestival(){return runFestivalAction("save");}
async function changeFestival(prepare){return runFestivalAction(prepare?"prepare":"cancel");}
async function settleFestival(){return runFestivalAction("settle");}

let stocktakeBooksBusy=false;
async function refreshStocktakeBooks() {
  const key=stocktakeKey();if(stocktakeBooksBusy||!key)return;
  if(["applied","applying"].includes(stocktakeRecord?.status))return showToast("反映中・確定済みの棚卸し表の帳簿数は変更できません");
  let actual;try{actual=new Map(collectStocktake().map(i=>[i.productId,i]));}catch(e){return showToast(e.message);}
  if(!confirm("最新の在庫数・翌月準備完了数から帳簿数を読み直します。入力済みの実数・備考は残します。読み直し後、内容を確認して保存してください。"))return;
  stocktakeBooksBusy=true;$w("stocktakeRefreshBooksBtn").disabled=true;
  try{
    const [saved,festival,products]=await Promise.all([db.collection(STOCKTAKES).doc(key).get({source:"server"}),db.collection(FESTIVALS).doc(nextFestivalMonth(key)).get({source:"server"}),db.collection(COLLECTION).get({source:"server"})]);
    if(stocktakeKey()!==key)return;
    const prior=saved.exists?saved.data():null;if(["applied","applying"].includes(prior?.status))throw Error("棚卸し反映が始まっています。この日の表を開き直してください");
    stocktakeFestival=festival.exists?festival.data():null;
    const stage=stagedForStocktake(),fallback=new Map((prior?.items||[]).map(i=>[i.productId,i]));
    allProducts=products.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.name||"").localeCompare(b.name||"","ja"));
    const items=allProducts.map(p=>{
      const old=actual.get(p.id)||fallback.get(p.id),stagedQty=stage.get(p.id)||0,legacyDeducted=stocktakeFestival?.status==="prepared"&&stocktakeFestival.stockMode!=="included"&&stagedQty>0;
      return {productId:p.id,name:p.name||"",code:p.code||"",category:p.category||"",unit:p.unit||"個",bookQty:inventoryStockQuantity(p.currentStock??0)+(legacyDeducted?stagedQty:0),stagedQty,legacyDeducted,stagedActual:old?.stagedActual??(stagedQty?null:0),warehouseActual:old?.warehouseActual??null,note:old?.note||""};
    });
    stocktakeRecord={...(prior||{}),status:"draft",items,bookRefreshed:true};renderStocktake();showToast("画面の帳簿数を読み直しました。実数を確認して「入力内容を保存」を押してください");
  }catch(e){showToast(e.message||"帳簿数を読み直せませんでした");}
  finally{stocktakeBooksBusy=false;$w("stocktakeRefreshBooksBtn").disabled=["applying","applied"].includes(stocktakeRecord?.status);}
}

// 出荷先台帳。QR版/JAN版で同じコードと登録内容を共有する。
const DESTINATIONS_COLLECTION = "inventory_shipping_destinations";
const INVENTORY_CONTROL_COLLECTION = "inventory_operation_controls";
let destinationLookupGeneration = 0, destinationLookupTimer = null;
let matchedDestinationCode = "", matchedDestinationRevision = null;
let destinationWasAutofilled = false;
let inventoryControlReady = false, inventoryResetLocked = false;
let resetPreview = null, resetRunning = false, controlUnsubscribe = null;
const destinationFields = ["slipPartner", "slipPartnerAddress", "slipPartnerTel", "slipShipTo"];
function normalizeDestinationCode(value) {
  const code = String(value || "").normalize("NFKC").trim().toUpperCase();
  if(code === "社内")return code;
  if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(code)) throw Error("出荷先コードは半角英数字・ハイフン・アンダーバーの1～32文字で入力してください");
  return code;
}
function destinationForm() {
  return Object.fromEntries(["partner","partnerAddress","partnerTel","shipTo"].map((key,i) => [key, document.getElementById(destinationFields[i]).value.trim()]));
}
function destinationFormSignature() { return JSON.stringify(destinationForm()); }
function destinationMessage(message) { document.getElementById("destinationLookupStatus").textContent = message; }
function prepareDestinationForm(type) {
  clearTimeout(destinationLookupTimer); destinationLookupGeneration++;
  matchedDestinationCode = ""; matchedDestinationRevision = null; destinationWasAutofilled = false;
  document.getElementById("destinationCodeWrap").style.display = type === "out" ? "block" : "none";
  document.getElementById("slipDestinationCode").value = "";
  document.getElementById("saveDestinationMaster").checked = true;
  destinationMessage("初回はコードと出荷先を手入力します。登録後は同じコードで呼び出せます。");
}
async function lookupShippingDestination() {
  if (document.getElementById("slipCreateType").value !== "out") return;
  const input = document.getElementById("slipDestinationCode");
  const raw = input.value;
  if (!raw.trim()) return destinationMessage("出荷先コードを入力してください。");
  let code;
  try { code = normalizeDestinationCode(raw); }
  catch (err) { destinationMessage(err.message); return; }
  const generation = ++destinationLookupGeneration, signature = destinationFormSignature();
  destinationMessage("出荷先を検索しています…");
  try {
    let doc = await db.collection(DESTINATIONS_COLLECTION).doc(code).get({ source: "server" });
    let destination = doc.exists ? doc.data() : null;
    if (!destination) {
      // 新方式でコードを保存した過去の出荷伝票も呼び出し元にできる。
      const history = await db.collection(SLIPS_COLLECTION).where("destinationCode", "==", code).get({ source: "server" });
      const prior = history.docs.filter(d => d.data().type === "out").sort((a,b) => {
        const seconds = d => d.data().createdAt?.seconds || 0;
        return seconds(b) - seconds(a);
      })[0];
      if (prior) destination = prior.data();
    }
    if (generation !== destinationLookupGeneration || document.getElementById("slipCreateType").value !== "out" ||
        normalizeDestinationCode(input.value) !== code) return;
    matchedDestinationCode = code;
    matchedDestinationRevision = doc.exists ? Number(doc.data().revision || 0) : null;
    if (!destination) {
      document.getElementById("saveDestinationMaster").checked = true;
      return destinationMessage("未登録のコードです。出荷先名・住所・TEL等を手入力し、伝票を保存してください。");
    }
    document.getElementById("saveDestinationMaster").checked = !doc.exists;
    if (destinationFormSignature() !== signature) {
      return destinationMessage("検索中に手入力されたため上書きしていません。必要なら「呼び出す」を押してください。");
    }
    input.value = code;
    destinationFields.forEach((id,i) => {
      document.getElementById(id).value = destination[["partner","partnerAddress","partnerTel","shipTo"][i]] || "";
    });
    destinationWasAutofilled = true;
    document.getElementById("saveDestinationMaster").checked = !doc.exists;
    destinationMessage(doc.exists ? "登録済みの出荷先を反映しました。変更を台帳に残す場合は下のチェックを入れてください。" : "過去の出荷伝票から反映しました。保存時に台帳へ登録します。");
  } catch (err) {
    if (generation === destinationLookupGeneration) destinationMessage("検索できませんでした。通信状態と出荷先台帳のルールを確認してください。");
    console.error(err);
  }
}
async function savePilotSlip(type, destinationCode, destination, slip, saveMaster, expectedRevision) {
  const slipRef = db.collection(SLIPS_COLLECTION).doc();
  await db.runTransaction(async tx => {
    await requireNoActiveReset(tx);
    let master = null, ref = null;
    if (type === "out") {
      const code = normalizeDestinationCode(destinationCode);
      if (!destination.partner && !destination.shipTo) throw Error("出荷先名を入力してください");
      ref = db.collection(DESTINATIONS_COLLECTION).doc(code);
      master = await tx.get(ref);
      if (master.exists && saveMaster) {
        if (expectedRevision === null || Number(master.data().revision || 0) !== expectedRevision) {
          throw Error("このコードは別の操作で登録・変更されています。コードで呼び出し直して確認してください");
        }
      }
      if (!master.exists || saveMaster) tx.set(ref, {
        code, ...destination, revision: master.exists ? Number(master.data().revision || 0) + 1 : 1,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: currentStaffName
      });
    }
    tx.set(slipRef, { ...slip, ...(type === "out" ? { destinationCode: normalizeDestinationCode(destinationCode) } : {}) });
  });
}
function inventoryWritesAllowed() {
  if (!inventoryControlReady || inventoryResetLocked) {
    showToast(inventoryResetLocked ? "在庫の初期化中です。完了するまで操作をお待ちください" : "運用設定を確認中です。追加ルールと通信状態を確認してください");
    return false;
  }
  return true;
}
function inventoryControlRef() { return db.collection(INVENTORY_CONTROL_COLLECTION).doc("current"); }
async function requireNoActiveReset(tx) {
  const state = await tx.get(inventoryControlRef());
  if (state.exists && state.data().state === "resetting") throw Error("初期化中のため在庫操作を停止しています");
  return state.exists?state.data():{};
}
function resetStatus(message) { document.getElementById("pilotResetStatus").textContent = message; }
async function collectInventoryResetPlan() {
  if (!auth.currentUser) throw Error("ログインしてください");
  const incomingCheck=await db.collection(ORDERS_COLLECTION).get({source:"server"});
  if(incomingCheck.docs.some(d=>incomingOpen(d.data(),"order")))throw Error("未入荷の通常発注・入荷待ちがあります。先に完了または未入荷分を取消してください");
  const disasterCheck=await db.collection(DISASTER_MOVEMENTS).get({source:"server"});
  if(disasterCheck.docs.some(d=>['disaster-sale-v1','disaster-purchase-v1'].includes(d.data().kind)&&['ordered','part_received'].includes(d.data().status)))throw Error("防災斡旋に未出荷注文・未入荷発注があります。先に完了または取消してください");
  const names = [COLLECTION,MOVEMENTS_COLLECTION,SLIPS_COLLECTION,FESTIVALS,STOCKTAKES];
  const snapshots = await Promise.all(names.map(name => db.collection(name).get({ source:"server" })));
  const plan = Object.fromEntries(names.map((name,i) => [name,snapshots[i].docs]));
  const reserved = plan[COLLECTION].filter(d => Number(d.data().reservedStock || 0) !== 0);
  const prepared = plan[FESTIVALS].filter(d => d.data().status === "prepared");
  const applying = plan[STOCKTAKES].filter(d => d.data().status === "applying");
  if (reserved.length || prepared.length || applying.length) {
    throw Error("月始祭の準備在庫または反映中の棚卸しがあるため初期化できません。先に準備取消・棚卸しの完了状態を確認してください");
  }
  return plan;
}
function resetCounts(plan) {
  return "入出庫履歴 " + plan[MOVEMENTS_COLLECTION].length + "件、入荷・出荷伝票 " + plan[SLIPS_COLLECTION].length +
    "件、通常商品 " + plan[COLLECTION].length + "件の現在庫を0にします。";
}
function downloadResetBackup(plan) {
  const payload = { savedAt: new Date().toISOString(), projectId:firebase.app().options.projectId, collections:{} };
  [COLLECTION,MOVEMENTS_COLLECTION,SLIPS_COLLECTION].forEach(name => {
    payload.collections[name] = plan[name].map(doc => ({ id:doc.id, data:doc.data() }));
  });
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
  const a = document.createElement("a");a.href=url;a.download="在庫初期化前バックアップ_"+new Date().toISOString().slice(0,10)+".json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function previewPilotReset() {
  if (resetRunning) return;
  document.getElementById("pilotResetExecuteBtn").disabled = true;
  resetPreview = null;
  try {
    resetPreview = await collectInventoryResetPlan();
    resetStatus("対象："+firebase.app().options.projectId+"\n"+resetCounts(resetPreview)+"\n紙製御み霊箱以外の通常商品も対象です。商品マスタ・出荷先台帳は残します。");
    document.getElementById("pilotResetExecuteBtn").disabled = false;
    document.getElementById("pilotResetBackupBtn").disabled = false;
  } catch (err) { resetStatus(err.message || "確認できませんでした。ルールと通信状態を確認してください"); }
}
async function acquireInventoryReset(runId) {
  const uid=auth.currentUser?.uid;
  if (!uid) throw Error("ログインしてください");
  const ref=inventoryControlRef();
  await db.runTransaction(async tx=>{
    const previous=await tx.get(ref);
    if(previous.exists&&previous.data().state==="resetting"&&previous.data().ownerUid!==uid) throw Error("別の担当者が初期化中です");
    tx.set(ref,{state:"resetting",ownerUid:uid,runId,startedBy:currentStaffName,startedAt:firebase.firestore.FieldValue.serverTimestamp()});
  });
  inventoryResetLocked=true;
}
async function releaseInventoryReset(runId, state, message) {
  await db.runTransaction(async tx=>{
    const doc=await tx.get(inventoryControlRef());
    if (!doc.exists || doc.data().runId!==runId || doc.data().ownerUid!==auth.currentUser?.uid) throw Error("初期化の実行状態が変わりました");
    tx.update(inventoryControlRef(),{state,message,finishedAt:firebase.firestore.FieldValue.serverTimestamp()});
  });
  inventoryResetLocked = state === "resetting";
}
async function performInventoryReset(plan, progress) {
  let processed=0;
  for (const name of [MOVEMENTS_COLLECTION,SLIPS_COLLECTION]) {
    const docs=plan[name];
    for(let i=0;i<docs.length;i+=350){
      const batch=db.batch();docs.slice(i,i+350).forEach(doc=>batch.delete(doc.ref));
      await batch.commit();processed+=Math.min(350,docs.length-i);progress(processed);
    }
  }
  const products=plan[COLLECTION];
  for(let i=0;i<products.length;i+=350){
    const batch=db.batch();products.slice(i,i+350).forEach(doc=>batch.update(doc.ref,{currentStock:0,...inventoryStockAudit(doc.data().currentStock??0,0),reservedStock:0,openingStockImportId:firebase.firestore.FieldValue.delete(),openingStockImportedAt:firebase.firestore.FieldValue.delete()}));
    await batch.commit();processed+=Math.min(350,products.length-i);progress(processed);
  }
  // 同時更新などがあれば完了と扱わず、再実行可能な停止状態にする。
  const after=await Promise.all([COLLECTION,MOVEMENTS_COLLECTION,SLIPS_COLLECTION].map(name=>db.collection(name).get({source:"server"})));
  if(after[1].docs.length||after[2].docs.length||after[0].docs.some(d=>Number(d.data().currentStock||0)!==0||Number(d.data().reservedStock||0)!==0)) {
    throw Error("別操作によるデータ変更が検出されました。他の端末を停止して初期化を再実行してください");
  }
}
async function executePilotReset() {
  if(!resetPreview||resetRunning)return;
  if(!confirm(resetCounts(resetPreview)+"\n他の端末・旧版アプリの操作を止めてください。削除した履歴は元に戻せません。実行しますか？"))return;
  resetRunning=true;
  const runId=Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
  let locked=false, mutationsStarted=false;
  document.getElementById("pilotResetExecuteBtn").disabled=true;
  document.getElementById("pilotResetPreviewBtn").disabled=true;
  try {
    await acquireInventoryReset(runId);locked=true;
    const fresh=await collectInventoryResetPlan();
    downloadResetBackup(fresh);
    resetStatus("バックアップのダウンロードを開始しました。初期化しています…");
    mutationsStarted=true;
    await performInventoryReset(fresh,n=>resetStatus("初期化中："+n+"件処理しました。この画面を閉じないでください。"));
    await releaseInventoryReset(runId,"complete","履歴・伝票削除、通常商品の現在庫0をサーバーで確認");
    historySelected.clear();slipSelected.clear();resetPreview=null;
    resetStatus("初期化が完了しました。履歴・入荷出荷伝票が0件、通常商品の現在庫が0であることを確認しました。");
    showToast("初期化が完了しました");
  } catch(err) {
    console.error(err);
    if(locked&&!mutationsStarted) {
      try{await releaseInventoryReset(runId,"cancelled",err.message||"処理前に停止");}catch(releaseError){console.error(releaseError);}
    }
    resetStatus((err.message||"初期化が中断されました")+"\n"+(mutationsStarted?"一部処理済みの可能性があります。同じ担当者で対象を確認し、初期化を再実行してください。":"初期化は完了していません。"));
  } finally {resetRunning=false;document.getElementById("pilotResetPreviewBtn").disabled=false;}
}
function clearInventoryFormsForReset() {
  invalidateOpeningStock();
  destinationLookupGeneration++;clearTimeout(destinationLookupTimer);
  document.querySelectorAll(".modal-overlay.show").forEach(el=>el.classList.remove("show"));
  editingId=null;movingProductId=null;openSlipId=null;openOrderId=null;currentSlipItems=[];
  setSlipScannerMode(false);
}
function initPilotTools() {
  document.getElementById("searchBox").value="";
  document.getElementById("destinationLookupBtn").addEventListener("click",lookupShippingDestination);
  const code=document.getElementById("slipDestinationCode");
  code.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();clearTimeout(destinationLookupTimer);lookupShippingDestination();}});
  code.addEventListener("input",()=>{
    destinationLookupGeneration++;clearTimeout(destinationLookupTimer);
    if(destinationWasAutofilled){destinationFields.forEach(id=>document.getElementById(id).value="");destinationWasAutofilled=false;}
    matchedDestinationCode="";matchedDestinationRevision=null;
    document.getElementById("saveDestinationMaster").checked=true;
    destinationMessage("コード入力後に呼び出します。未登録なら手入力で登録します。");
    destinationLookupTimer=setTimeout(lookupShippingDestination,350);
  });
  code.addEventListener("blur",()=>{clearTimeout(destinationLookupTimer);lookupShippingDestination();});
  document.getElementById("pilotResetPreviewBtn").addEventListener("click",previewPilotReset);
  document.getElementById("pilotResetBackupBtn").addEventListener("click",()=>{if(resetPreview)downloadResetBackup(resetPreview);});
  document.getElementById("pilotResetExecuteBtn").addEventListener("click",executePilotReset);
  document.addEventListener("click",e=>{
    if(!auth.currentUser||e.target.closest("#pilotResetPanel")||e.target.closest("#logoutBtn"))return;
    if(inventoryResetLocked&&e.target.closest("button,a")){e.preventDefault();e.stopImmediatePropagation();showToast("在庫の初期化中です");}
  },true);
  auth.onAuthStateChanged(user=>{
    if(controlUnsubscribe)controlUnsubscribe();
    inventoryControlReady=false;inventoryResetLocked=false;shippingAllEnabled=false;renderShippingPolicy();
    if(!user)return;
    controlUnsubscribe=inventoryControlRef().onSnapshot(doc=>{
      const wasLocked=inventoryResetLocked;
      inventoryControlReady=true;inventoryResetLocked=doc.exists&&doc.data().state==="resetting";
      shippingAllEnabled=doc.exists&&doc.data().shippingAllEnabled===true;renderShippingPolicy();
      if(inventoryResetLocked&&!wasLocked)clearInventoryFormsForReset();
      document.getElementById("pilotOperationMessage").textContent=inventoryResetLocked?"現在、在庫の初期化中です。完了するまで通常操作を停止してください。":"出荷の運用状態は下の「出荷・在庫連動の運用設定」を確認してください。商品検索は空欄で開始します。";
    },err=>{console.error(err);inventoryControlReady=false;shippingAllEnabled=false;renderShippingPolicy();document.getElementById("pilotOperationMessage").textContent="運用設定を読み込めません。READMEの追加ルールを確認してください。";});
  });
}


// ===================== 開始在庫の一括入力（既存商品専用） =====================
let openingStockPlan = null;
let openingStockGeneration = 0;
let openingStockBusy = false;
const OPENING_STOCK_HEADERS = ["商品ID", "商品コード", "商品名", "単位", "開始在庫数"];
function openingStockStatus(message) { document.getElementById("openingStockStatus").textContent = message; }
function invalidateOpeningStock() {
  openingStockGeneration++;
  openingStockPlan = null;
  document.getElementById("openingStockApplyBtn").disabled = true;
  document.getElementById("openingStockPreview").replaceChildren();
}
function openingText(value) { return String(value ?? "").normalize("NFKC").trim(); }
function parseOpeningQuantity(value) {
  const text = openingText(value);
  if (text === "") return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) throw Error("開始在庫数は0以上の整数で入力してください");
  const qty = Number(text.replace(/,/g,""));
  if (!Number.isSafeInteger(qty)) throw Error("開始在庫数が大きすぎます");
  return qty;
}
function buildOpeningStockPlan(rows, products) {
  const used = new Set(), plan = [], errors = [];
  rows.forEach((row,index) => {
    try {
      const qty = parseOpeningQuantity(row["開始在庫数"]);
      if (qty === null) return; // 空欄は変更しない。0は入力値として扱う。
      const id = String(row["商品ID"] ?? "").trim();
      const code = openingText(row["商品コード"]);
      const name = openingText(row["商品名"]);
      let matches;
      if (id) matches = products.filter(p => p.id === id);
      else if (code) matches = products.filter(p => openingText(p.code) === code);
      else if (name) matches = products.filter(p => openingText(p.name) === name);
      else throw Error("商品ID・商品コード・商品名のいずれかが必要です");
      if (matches.length !== 1) throw Error(matches.length ? "商品が複数あります。商品IDで指定してください" : "既存商品が見つかりません");
      const p = matches[0];
      if (code && code !== openingText(p.code)) throw Error("商品コードが一致しません");
      if (name && name !== openingText(p.name)) throw Error("商品名が一致しません");
      if (openingText(row["単位"]) && openingText(row["単位"]) !== openingText(p.unit)) throw Error("単位が一致しません。商品に登録された単位の数量を入力してください");
      if (used.has(p.id)) throw Error("同じ商品が重複しています");
      used.add(p.id);
      if (Number(p.currentStock || 0) !== 0) throw Error("現在庫が0ではありません。開始在庫で上書きできません");
      if (Number(p.reservedStock || 0) !== 0) throw Error("準備在庫があるため登録できません");
      if (p.openingStockImportId) throw Error("開始在庫は登録済みです。修正は入出庫または棚卸しで行ってください");
      plan.push({id:p.id, code:p.code || "", name:p.name || "", unit:p.unit || "", qty});
    } catch(err) { errors.push((index+2)+"行目："+err.message); }
  });
  if (errors.length) throw Error(errors.slice(0,20).join("\n")+(errors.length>20?"\nほか "+(errors.length-20)+"件":""));
  if (!plan.length) throw Error("開始在庫数が入力された行がありません。空欄は取り込みません");
  if (plan.length > 150) throw Error("1回150商品までです。ファイルを分けてください");
  return plan;
}
async function exportOpeningStockSheet() {
  if (!inventoryWritesAllowed() || openingStockBusy) return;
  if (typeof XLSX === "undefined") { showToast("Excel機能が読み込まれていません"); return; }
  try {
    const snapshot = await db.collection(COLLECTION).get({source:"server"});
    const only = document.getElementById("openingStockOnlyOmi").checked;
    const products = snapshot.docs.map(d=>({...d.data(),id:d.id})).filter(p=>!only||openingText(p.name).includes("紙製御み霊箱"));
    if (!products.length) throw Error("対象商品がありません。「紙製御み霊箱のみ」の選択や商品名を確認してください");
    products.sort((a,b)=>(a.code||a.name||"").localeCompare(b.code||b.name||"","ja"));
    const sheet = XLSX.utils.aoa_to_sheet([OPENING_STOCK_HEADERS,...products.map(p=>[p.id,String(p.code||""),p.name||"",p.unit||"",""])]);
    sheet["!cols"]=[{wch:30},{wch:20},{wch:38},{wch:10},{wch:16}];
    sheet["!autofilter"]={ref:sheet["!ref"]};
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,sheet,"開始在庫入力");
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
      ["開始在庫の入力方法"],
      ["開始在庫入力シートの「開始在庫数」のみ入力してください。商品ID・コード・名称・単位は変えないでください。"],
      ["空欄は変更しません。0は在庫0として登録します。箱換算は行いません。登録単位の総数を入力してください。"],
      ["現在庫0・開始在庫未登録の商品が対象です。1回150商品まで。商品は新規作成しません。"],
      ["取り込み前に他の端末の在庫操作を止め、画面の照合結果を確認してください。"],
      ["登録後に初期化を実行すると入力した開始在庫も0になります。初期化は先に行ってください。"]
    ]),"入力方法");
    wb.Sheets["入力方法"]["!cols"]=[{wch:115}];
    XLSX.writeFile(wb,"開始在庫入力_商品一覧.xlsx");
    openingStockStatus(products.length+"商品の入力表を出力しました。「開始在庫数」を入力し、この欄で読み込んでください。");
  } catch(err) { openingStockStatus(err.message || "入力表を出力できませんでした"); }
}
async function handleOpeningStockFile(e) {
  invalidateOpeningStock();
  const generation=openingStockGeneration, uid=auth.currentUser?.uid;
  const file=e.target.files[0];
  if (!file || !inventoryWritesAllowed() || openingStockBusy) return;
  openingStockStatus("Excelを読み込み、最新の商品情報と照合しています…");
  try {
    if(typeof XLSX === "undefined") throw Error("Excel機能が読み込まれていません");
    const workbook=XLSX.read(await file.arrayBuffer(),{type:"array"});
    const sheet=workbook.Sheets["開始在庫入力"] || workbook.Sheets[workbook.SheetNames[0]];
    const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:false,blankrows:true});
    const headers=(matrix[0] || []).map(openingText);
    if (!headers.includes("開始在庫数") || !headers.some(h=>["商品ID","商品コード","商品名"].includes(h))) throw Error("1行目の見出しが違います。開始在庫用の入力表を使ってください");
    if (headers.some((h,i)=>h&&headers.indexOf(h)!==i)) throw Error("同じ列名が重複しています");
    const rows=matrix.slice(1).map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]??""])));
    const snapshot=await db.collection(COLLECTION).get({source:"server"});
    const plan=buildOpeningStockPlan(rows,snapshot.docs.map(d=>({...d.data(),id:d.id})));
    if(generation!==openingStockGeneration || uid!==auth.currentUser?.uid || inventoryResetLocked || !inventoryControlReady)return;
    openingStockPlan=plan;
    const body=document.getElementById("openingStockPreview");body.replaceChildren();
    plan.forEach(p=>{const tr=document.createElement("tr");[p.code,p.name,"0",p.qty,p.unit].forEach(value=>{const td=document.createElement("td");td.textContent=String(value);tr.appendChild(td);});body.appendChild(tr);});
    openingStockStatus(plan.length+"商品を照合しました。現在庫0から入力数に設定します。空欄の行は変更しません。");
    document.getElementById("openingStockApplyBtn").disabled=false;
  } catch(err) { if(generation===openingStockGeneration)openingStockStatus(err.message || "読み込みに失敗しました"); }
}
async function commitOpeningStock(plan, importId, staff) {
  const refs=plan.map(p=>db.collection(COLLECTION).doc(p.id));
  const movementRefs=plan.map(()=>db.collection(MOVEMENTS_COLLECTION).doc());
  await db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);
    const docs=[];
    for(const ref of refs)docs.push(await tx.get(ref));
    docs.forEach((doc,i)=>{
      if(!doc.exists)throw Error("商品が削除されました。Excelを読み込み直してください");
      const p=doc.data(), row=plan[i];
      if(p.openingStockImportId || Number(p.currentStock||0)!==0 || Number(p.reservedStock||0)!==0 || (p.name||"")!==row.name || (p.code||"")!==row.code || (p.unit||"")!==row.unit) throw Error("商品・在庫情報が変わりました："+row.name+"。Excelを読み込み直してください");
    });
    const timestamp=firebase.firestore.FieldValue.serverTimestamp();
    plan.forEach((row,i)=>{
      tx.update(refs[i],{currentStock:row.qty,...inventoryStockAudit(0,row.qty,staff),openingStockImportId:importId,openingStockImportedAt:timestamp});
      if(row.qty>0)tx.set(movementRefs[i],{productId:row.id,productName:row.name,unit:row.unit,type:"in",qty:row.qty,note:"運用開始時の開始在庫（Excel一括入力）",staff,createdAt:timestamp,openingStockImportId:importId});
    });
  });
}
async function applyOpeningStock() {
  if(!inventoryWritesAllowed() || openingStockBusy || !openingStockPlan)return;
  const plan=openingStockPlan.map(p=>({...p}));
  if(!confirm(plan.length+"商品の開始在庫を登録します。数量は加算ではなく、現在庫0から入力数に設定します。実行しますか？"))return;
  openingStockBusy=true;document.getElementById("openingStockApplyBtn").disabled=true;
  document.getElementById("openingStockFile").disabled=true;
  try {
    await commitOpeningStock(plan,"opening-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2),currentStaffName);
    invalidateOpeningStock();document.getElementById("openingStockFile").value="";
    openingStockStatus(plan.length+"商品の開始在庫を登録しました。数量が1以上の行は入出庫履歴に「運用開始時の開始在庫」として残しました。");
    showToast("開始在庫を登録しました");
  } catch(err) {
    invalidateOpeningStock();
    openingStockStatus((err.message||"登録結果を確認できませんでした")+"\n在庫一覧と履歴を確認してからExcelを読み込み直してください。");
  } finally {openingStockBusy=false;document.getElementById("openingStockFile").disabled=false;}
}
function initOpeningStockTools() {
  document.getElementById("openingStockExportBtn").addEventListener("click",exportOpeningStockSheet);
  document.getElementById("openingStockFile").addEventListener("change",handleOpeningStockFile);
  document.getElementById("openingStockApplyBtn").addEventListener("click",applyOpeningStock);
  auth.onAuthStateChanged(()=>invalidateOpeningStock());
}

// 商品バーコードの用紙選択。23mmは縮小印刷のため実機で読取確認が必要。
let productLabelSize = "23";
let productLabelPreviewCount = 0;
let compactBarcodeReduction = 1;
let productLabelVerticalOffset = 0;
// 300dpiで1モジュールを2ドットにそろえ、線と隙間の端数縮小を避ける。
function makeCompactProductBarcode(code) {
  const bits = ean13Bits(code);
  const canvas = document.createElement("canvas");
  // EAN-13：左11・右7モジュールの白地を含む113モジュール。
  canvas.width = 226;
  canvas.height = 72;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "商品バーコード " + code);
  const context = canvas.getContext("2d");
  if (!context) throw Error("バーコードの画像を作成できませんでした");
  context.imageSmoothingEnabled = false;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, 226, 72);
  context.fillStyle = "#000";
  // 黒い連続区間をまとめて補正する。太いバーの内部に白い隙間を作らない。
  for (let i = 0; i < bits.length;) {
    if (bits[i] !== "1") { i++; continue; }
    const start = i;
    while (i < bits.length && bits[i] === "1") i++;
    const guard = start < 3 || start >= 45 && start < 50 || start >= 92;
    const width = Math.max(1, (i - start) * 2 - compactBarcodeReduction);
    context.fillRect((11 + start) * 2, 0, width, guard ? 68 : 64);
  }
  return canvas;
}

function makeProductLabelSvg(code) {
  return productLabelSize === "23" ? makeCompactProductBarcode(code) : makeEanSvg(code);
}
// 数字は画像から分けて専用の行へ。画像の下端で文字を切らない。
function renderProductBarcodeBox(box) {
  const code = box.dataset.barcode;
  box.replaceChildren(makeProductLabelSvg(code));
  if (productLabelSize === "23") {
    const digits = document.createElement("div");
    digits.className = "product-label-digits";
    digits.textContent = code;
    box.appendChild(digits);
  }
}
// 文字を省略せず枠内に収める。収まらないときは小型シールの印刷を止める。
function fitCompactProductText() {
  if (productLabelSize !== "23") return true;
  let fits = true;
  document.getElementById("qrBulkGrid").querySelectorAll(".brother-product-label").forEach(cell => {
    [[".product-label-name", 5, 3.5, 0.1], [".product-label-color", 5.5, 3.8, 0.1], [".product-label-price", 6.5, 5, 0.25]].forEach(([selector, start, min, step]) => {
      const element = cell.querySelector(selector);
      if (!element) { fits = false; return; }
      if (element.hidden) return;
      let size = start;
      element.style.fontSize = size + "pt";
      const overflows = () => element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth;
      if (element.clientWidth <= 0 || element.clientHeight <= 0) { fits = false; return; }
      while (overflows() && size > min) {
        size = Math.max(min, Math.round((size - step) * 100) / 100);
        element.style.fontSize = size + "pt";
      }
      if (overflows()) fits = false;
    });
    if (cell.scrollHeight > cell.clientHeight || cell.scrollWidth > cell.clientWidth) fits = false;
  });
  return fits;
}

function updateProductLabelSize() {
  const select = document.getElementById("productLabelSizeSelect");
  productLabelSize = select.value === "62" ? "62" : "23";
  compactBarcodeReduction = document.getElementById("productBarcodeWeightSelect").value === "standard" ? 0 : 1;
  document.getElementById("productBarcodeWeightTools").hidden = productLabelSize !== "23";
  document.getElementById("productLabelOffsetTools").hidden = productLabelSize !== "23";
  const offset=Number(document.getElementById("productLabelOffsetSelect").value);
  productLabelVerticalOffset=Number.isFinite(offset)?Math.max(-.6,Math.min(.6,offset)):0;
  const area = document.getElementById("qrBulkPrintArea");
  area.style.setProperty("--product-label-offset-y", productLabelVerticalOffset+"mm");
  area.classList.remove("brother-qr-mode", "brother-pick-mode", "brother-product-small-mode");
  area.classList.add("brother-product-mode");
  if (productLabelSize === "23") area.classList.add("brother-product-small-mode");
  document.getElementById("qrBulkGrid").querySelectorAll(".product-label-bars").forEach(renderProductBarcodeBox);
  // 大きい用紙へ戻した場合は通常サイズに戻す。
  document.getElementById("qrBulkGrid").querySelectorAll(".product-label-name, .product-label-color, .product-label-price").forEach(element => { element.style.fontSize = ""; });
  document.getElementById("qrBulkTitle").textContent = productLabelSize === "23" ? "商品バーコード・商品名・価格（23×23mm）" : "商品バーコード・商品名・価格（62×29mm）";
  document.getElementById("qrBulkHint").textContent = productLabelPreviewCount + "枚／" + (productLabelSize === "23"
    ? "DK-1221（23×23mm）。上下の余白を広くした配置（約3mm）。縦向き・300dpi・倍率100%・余白はアプリ指定（既定）・ヘッダー／フッターなし。上下にずれるときは「印字の上下位置」で調整してください。用紙に合わせる拡大縮小は使わないでください。商品名2行・色1行・価格の順に印刷します。色は商品名末尾の既知の色名から分けて表示し、判別できない場合は商品名に残します。標準より小さいバーコードです。最初に1枚だけ印刷し、Tera HW0010で商品が正しく開くか確認してください。POSでの読取は未確認です。"
    : "DK-1209（62×29mm）。倍率100%・ヘッダー／フッターなし。価格は商品マスタの売価です。POS利用には同じ商品番号と価格の登録が必要です。");
  if (productLabelSize === "23") document.getElementById("qrBulkHint").textContent += compactBarcodeReduction
    ? " 線は「細く補正」です。線が欠ける場合は「標準」に戻してください。"
    : " 線は「標準」です。黒い線が太る場合は「細く補正」を試してください。";
  const fits = fitCompactProductText();
  document.getElementById("qrBulkPrintOkBtn").disabled = !fits;
  if (!fits) document.getElementById("qrBulkHint").textContent += " 文字または印刷範囲が収まらない商品があります。商品名・余白を確認するか、用紙を62×29mmに切り替えてください。";
  updateLabelPrinterGuide();
  return fits;
}
function initProductLabelSizes() {
  const select = document.getElementById("productLabelSizeSelect");
  select.value = productLabelSize;
  select.addEventListener("change", updateProductLabelSize);
  const weight = document.getElementById("productBarcodeWeightSelect");
  weight.value = "thin";
  weight.addEventListener("change", updateProductLabelSize);
  const offset=document.getElementById("productLabelOffsetSelect");offset.value="0";offset.addEventListener("change",updateProductLabelSize);
}

// ブラウザ・ドライバーの実設定は読めないため、今回選ぶ設定と開き方を表示する。
function updateLabelPrinterGuide() {
  const area = document.getElementById("qrBulkPrintArea");
  const small = area.classList.contains("brother-product-small-mode") || area.classList.contains("brother-qr-mode");
  const compactBarcode = area.classList.contains("brother-product-small-mode");
  document.getElementById("printerGuidePaper").textContent = small ? "23×23mm（DK-1221）" : "62×29mm（DK-1209）";
  document.getElementById("printerGuideOrientation").textContent = small ? "縦（23×23mm）" : "横（62×29mm）";
  document.getElementById("printerGuideWeight").textContent = compactBarcode ? (compactBarcodeReduction ? "細く補正（印字太り対策）" : "標準") : "標準";
  document.getElementById("printerGuideResolution").textContent = compactBarcode ? "300dpi" : "プリンターの標準設定";
  document.getElementById("printerGuideSummary").textContent = "今回の用紙：" + (small ? "23×23mm" : "62×29mm") + (small ? " ／ 縦" : " ／ 横") + " ／ 倍率100% ／ 余白はアプリ指定（既定） ／ ヘッダー・フッターなし" + (compactBarcode ? " ／ 上下余白広め ／ 位置 "+(productLabelVerticalOffset>0?"+":"")+productLabelVerticalOffset+"mm" : "");
}
function openLabelPrinterGuide() {
  updateLabelPrinterGuide();
  const guide = document.getElementById("labelPrinterGuide");
  guide.open = true;
  const summary = document.getElementById("labelPrinterGuideToggle");
  summary.focus();
  summary.scrollIntoView({block:"nearest", behavior:"smooth"});
}
function initLabelPrinterGuide() {
  document.getElementById("qrPrinterHelpBtn").addEventListener("click", openLabelPrinterGuide);
}

let barcodeEditSaveBusy = false;
let pendingBarcodeTransfer = null;
const barcodeEditFieldIds = ["editName","editColor","editCode","editBarcode","editSupplier","editLot","editCategory","editUnit","editPackSize","editPrice","editStock","editMinStock","editNote"];
function barcodeProductState(product) {
  return JSON.stringify(["name","color","code","barcode","barcodeAliases","supplier","lot","category","unit","price","currentStock","reservedStock","minStock","note","disasterPackSize"].map(key=>product[key]??null));
}
function barcodeEditFormState() { return JSON.stringify(barcodeEditFieldIds.map(id=>document.getElementById(id).value)); }
function clearBarcodeEditStatus() {
  pendingBarcodeTransfer = null;
  document.getElementById("editBarcodeStatus").textContent = "";
  document.getElementById("editBarcodeTransferBtn").hidden = true;
}
function setBarcodeEditBusy(busy) {
  barcodeEditSaveBusy = busy;
  document.getElementById("editSaveBtn").disabled = busy;
  document.getElementById("editBarcodeTransferBtn").disabled = busy;
  barcodeEditFieldIds.forEach(id=>{document.getElementById(id).disabled=busy;});
}
function showBarcodeEditFailure(error, targetId, requested, data, formState) {
  barcodeError(error);
  if (editingId !== targetId || barcodeEditFormState() !== formState) return;
  clearBarcodeEditStatus();
  document.getElementById("editBarcodeStatus").textContent = error.message || "保存できませんでした";
  const conflict = error.barcodeConflict;
  if (conflict?.kind !== "alias") return;
  pendingBarcodeTransfer = {targetId, requested, data, formState, conflict};
  const button = document.getElementById("editBarcodeTransferBtn");
  button.textContent = "旧番号の使用先を確認して、この商品へ付け替える";
  button.hidden = false;
}
async function confirmBarcodeAliasTransfer() {
  const pending = pendingBarcodeTransfer;
  if (barcodeEditSaveBusy || !pending || !inventoryWritesAllowed()) return;
  if (editingId !== pending.targetId || barcodeEditFormState() !== pending.formState) {
    clearBarcodeEditStatus();return showToast("入力内容が変わりました。保存し直して確認してください");
  }
  const c=pending.conflict;
  const message = "番号："+pending.requested+"\n変更元："+c.ownerName+"（商品コード "+c.ownerCode+"）\n変更元の現在番号："+c.currentBarcode+"\n変更先："+pending.data.name+"（商品コード "+pending.data.code+"）\n\nこの番号を変更元の旧番号から外し、変更先へ登録します。変更元の現在番号は変更しません。\nこの番号が印刷された変更元の古いシールは、今後変更先の商品を開きます。古いシールを使わず、貼り替えてください。\n付け替えて保存しますか？";
  if(!confirm(message)) return;
  setBarcodeEditBusy(true);
  try {
    await ensureProductBarcode(pending.targetId,pending.requested,pending.data,{fromProductId:c.ownerId,ownerState:c.ownerState,targetState:c.targetState});
    renderProductList();showToast("旧番号を付け替えて保存しました。対象商品のシールを貼り替えてください");
    if(editingId===pending.targetId)closeEditModal();
  } catch(error) { showBarcodeEditFailure(error,pending.targetId,pending.requested,pending.data,pending.formState); }
  finally { setBarcodeEditBusy(false); }
}
function initBarcodeTransferTools() {
  document.getElementById("editBarcodeTransferBtn").addEventListener("click",confirmBarcodeAliasTransfer);
  barcodeEditFieldIds.forEach(id=>document.getElementById(id).addEventListener("input",clearBarcodeEditStatus));
}

// 印刷ジョブ全体の用紙指定。ラベルの子要素だけに名前付きページを割り当てない。
function labelPaperSettings() {
  const area = document.getElementById("qrBulkPrintArea");
  const small = area.classList.contains("brother-product-small-mode") || area.classList.contains("brother-qr-mode");
  const product = area.classList.contains("brother-product-mode");
  return {size: small ? "23mm 23mm" : "62mm 29mm", margin: small ? (area.classList.contains("brother-qr-mode") ? "2mm" : "1.9mm") : (product ? "1.8mm" : "0")};
}
function clearLabelPaperSize() {
  const style = document.getElementById("activeLabelPaperStyle");
  if (style) style.remove();
}
function applyLabelPaperSize() {
  clearLabelPaperSize();
  if (!document.body.classList.contains("label-print")) return;
  const paper = labelPaperSettings();
  const style = document.createElement("style");
  style.id = "activeLabelPaperStyle";
  // 匿名ページにも指定し、親ページが前回の29×90mm等になることを防ぐ。
  style.textContent = "@page { size:" + paper.size + "; margin:" + paper.margin + "; }\n" +
    "@media print { html, body.label-print, body.label-print * { page:auto !important; } }";
  document.head.appendChild(style);
}
window.addEventListener("beforeprint", applyLabelPaperSize);
window.addEventListener("afterprint", clearLabelPaperSize);

// 個体別の検品専用EAN-13。商品用番号と独立し、再印刷しても同じ番号を使う。
const INSPECTION_UNIT_LIMIT = 300;
let inspectionScanQueue = Promise.resolve();
function inspectionPlan(items,required=null) {
  if(!Array.isArray(items)||!items.length)throw Error("出荷商品がありません");
  if(required!==null&&(!Array.isArray(required)||required.length!==items.length||required.some(v=>typeof v!=="boolean")))throw Error("検品対象の登録内容を確認してください");
  let count=0;const rows=[],signature=[];
  items.forEach((item,index)=>{
    if(!item.productId||typeof item.productId!=="string")throw Error("商品を確認してください");
    const qty=inventoryQuantity(item.plannedQty,"出荷数量");if(!qty)throw Error("出荷数量は1以上にしてください");
    const needs=required===null||required[index];
    signature.push(required===null?[index,item.productId,qty]:[index,item.productId,qty,needs]);
    if(needs){count+=qty;rows.push([index,item.productId,qty]);}
  });
  if(count>INSPECTION_UNIT_LIMIT)throw Error("JAN検品対象は1伝票300個までです。伝票を分けてください");
  return {signature:JSON.stringify(signature),count,rows};
}
function inspectionLedger(s) {
  const plan=inspectionPlan(s.items,s.inspectionVersion===2?s.inspectionRequired:null);
  if(![1,2].includes(s.inspectionVersion)||s.inspectionPlan!==plan.signature||!Array.isArray(s.inspectionUnits)||s.inspectionUnits.length!==plan.count)throw Error("検品番号と出荷内容が一致しません。伝票を確認してください");
  const codes=new Set(),positions=new Set();
  for(const u of s.inspectionUnits){
    const item=s.items[u.itemIndex],pos=u.itemIndex+":"+u.unitIndex;
    if(!validEan13(u.code)||!item||u.productId!==item.productId||!Number.isSafeInteger(u.itemIndex)||!Number.isSafeInteger(u.unitIndex)||u.unitIndex<1||u.unitIndex>Number(item.plannedQty)||s.inspectionVersion===2&&!s.inspectionRequired[u.itemIndex]||codes.has(u.code)||positions.has(pos)||typeof u.used!=="boolean")throw Error("検品番号の登録内容を確認してください");
    codes.add(u.code);positions.add(pos);
  }
  return s.inspectionUnits;
}
function inspectionCounts(s) {
  const units=inspectionLedger(s);return s.items.map((_,i)=>units.filter(u=>u.itemIndex===i&&u.used).length);
}
function assertInspectionComplete(s,entered,required=shippingRequiredMask(s)) {
  if(!Array.isArray(entered)||entered.length!==s.items.length||required.length!==s.items.length)throw Error("出荷明細を確認してください");
  const counts=required.some(Boolean)?inspectionCounts(s):s.items.map(()=>0);
  s.items.forEach((item,i)=>{
    const planned=inventoryQuantity(item.plannedQty,"出荷数量");
    if(required[i]&&s.inspectionVersion===2&&!s.inspectionRequired[i])throw Error("JAN検品対象が変わりました。新しい出荷伝票を作成してください");
    if(required[i]&&counts[i]!==planned)throw Error("紙製御み霊箱の商品JANと検品JANを数量分読み取ってください。未検品の数量があります");
    if(Number(entered[i]?.checkedQty)!==planned||!entered[i]?.checked)throw Error("出荷数量を確認してください");
  });
}
function updateInspectionLocal(s) {
  const old=allSlips.find(x=>x.id===s.id);if(old)Object.assign(old,s);
  if(openSlipId===s.id)syncInspectionCounts();
}
function syncInspectionCounts() {
  const s=allSlips.find(x=>x.id===openSlipId);if(!s||s.type!=="out")return;
  const required=shippingRequiredMask(s);let counts=s.items.map(i=>s.status==="done"?Number(i.checkedQty||0):0);
  if([1,2].includes(s.inspectionVersion)){try{counts=inspectionCounts(s);}catch(e){setSlipScanStatus(e.message,true);}}
  s.items.forEach((item,i)=>{
    const input=document.querySelector(`.slip-check-qty[data-idx="${i}"]`),check=document.querySelector(`.slip-check-box[data-idx="${i}"]`);
    const qty=s.status==="done"?Number(item.checkedQty||0):required[i]?counts[i]:Number(item.plannedQty);
    if(input){input.value=qty;input.readOnly=true;input.title=required[i]?"JAN検品済み数量":"JAN検品不要・出荷予定数量";}
    if(check){check.checked=s.status==="done"?!!item.checked:qty===Number(item.plannedQty);check.disabled=true;check.title=required[i]?"JAN検品":"JAN検品不要";}
  });
  const hasJan=required.some(Boolean),button=document.getElementById("slipDetailPrintCheckBtn");
  if(button)button.textContent=hasJan?"📋 出荷指示書・検品JAN":"📋 出荷指示書（JAN検品不要）";
  const complete=document.getElementById("slipDetailCompleteBtn");if(complete)complete.textContent="出荷確定・在庫に反映";
  const inactive=s.items.filter(i=>!shippingProductActive(shippingProductForItem(i),{shippingAllEnabled}));
  const notice=document.getElementById("shippingSlipPolicy");if(notice){notice.hidden=false;notice.textContent=inactive.length
    ?"棚卸し後の運用開始前の商品が含まれています。この伝票は出荷確定できません。紙製御み霊箱・防災用品だけ先に出荷する場合は伝票を分けてください。"
    :hasJan?"紙製御み霊箱だけJAN検品を行います。その他の商品はJAN検品不要です。数量を確認し、出荷確定で全明細の在庫を減らします。"
    :"全明細JAN検品不要です。出荷数量を確認し、出荷確定で在庫を減らします。";}
  const done=s.status==="done";
  for(const id of ["slipBluetoothModeBtn","slipScanFocusBtn"]) {const e=document.getElementById(id);if(e)e.disabled=done||!hasJan;}
  const pick=document.getElementById("slipPickLabelWrap");if(pick)pick.style.display=hasJan?"flex":"none";
  const scanner=document.getElementById("slipVerifyScannerBox");if(scanner)scanner.hidden=!hasJan;
  const finished=outgoingInspectionFinished(s),banner=document.getElementById("slipInspectionCompleteNotice");
  if(banner){banner.hidden=!finished;banner.textContent=done?"出荷完了・在庫反映済み": "✅ 全数のJAN検品が完了しました。出荷確定で在庫に反映してください（まだ在庫は減りません）。";}
  if(!hasJan)setSlipScannerMode(false);
}

function findInspectionCode(code) {
  for (const s of allSlips) {
    const unit=(s.inspectionUnits||[]).find(u=>u.code===code);
    if(unit)return {slip:s,unit};
  }
  return null;
}
async function ensureSlipInspection(slipId) {
  if (!inventoryWritesAllowed()) throw Error("現在は更新できません");
  const ref=db.collection(SLIPS_COLLECTION).doc(slipId);
  const registry=db.collection(BARCODE_REGISTRY),counterRef=registry.doc("_inspection_sequence");
  const result=await db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);
    const doc=await tx.get(ref);
    if(!doc.exists)throw Error("伝票が見つかりません");
    const s=doc.data();
    if(s.type!=="out")throw Error("出荷伝票を開いてください");
    if([1,2].includes(s.inspectionVersion)){inspectionLedger(s);return {id:slipId,...s};}
    if(s.inspectionVersion!=null)throw Error("検品方式の版が異なります。管理者に確認してください");
    if(s.status!=="draft")throw Error("完了済みの伝票には検品番号を新規発行できません");
    const products=await Promise.all(s.items.map(i=>tx.get(db.collection(COLLECTION).doc(i.productId))));
    if(products.some(p=>!p.exists))throw Error("商品が削除されています。出荷明細を確認してください");
    const required=products.map(p=>shippingPaperBox(p.data()));
    if(s.items.some((i,n)=>required[n]&&Number(i.checkedQty||0)!==0))throw Error("紙製御み霊箱に旧方式の確認数が残っています。新しい出荷伝票を作成してください");
    const plan=inspectionPlan(s.items,required),counter=plan.count?await tx.get(counterRef):{exists:false};
    let next=counter.exists?Number(counter.data().next):1;
    if(!Number.isSafeInteger(next)||next<1)throw Error("検品番号の採番設定を確認してください");
    const reserved=[];let attempts=0;
    while(reserved.length<plan.count){
      if(++attempts>plan.count+1000 || next>9999999999)throw Error("検品番号を発行できません。管理者に確認してください");
      const body="29"+String(next++).padStart(10,"0"),code=body+eanCheckDigit(body);
      const allocated=await tx.get(registry.doc(code));
      if(allocated.exists || allProducts.some(p=>p.barcode===code || (p.barcodeAliases||[]).includes(code)))continue;
      reserved.push(code);
    }
    const units=[];
    for(const [itemIndex,productId,qty] of plan.rows)for(let unitIndex=1;unitIndex<=qty;unitIndex++)units.push({code:reserved[units.length],itemIndex,productId,unitIndex,used:false});
    // すべての読み取りを済ませてから書く。採番台帳と伝票をまとめて確定。
    units.forEach(u=>tx.set(registry.doc(u.code),{kind:"inspection",slipId,itemIndex:u.itemIndex,unitIndex:u.unitIndex,productId:u.productId,used:false}));
    if(plan.count)tx.set(counterRef,{next});
    const changes={inspectionVersion:2,inspectionRequired:required,inspectionPlan:plan.signature,inspectionUnits:units,inspectionUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    tx.update(ref,changes);
    return {id:slipId,...s,...changes};
  });
  updateInspectionLocal(result);return result;
}
async function consumeInspectionUnit(slipId, code, productId) {
  if(!inventoryWritesAllowed())throw Error("現在は更新できません");
  const ref=db.collection(SLIPS_COLLECTION).doc(slipId),reg=db.collection(BARCODE_REGISTRY).doc(code);
  const result=await db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);
    const record=await tx.get(ref),allocation=await tx.get(reg);
    if(!record.exists)throw Error("伝票が削除されています");
    const s=record.data();
    if(s.type!=="out" || s.status!=="draft")throw Error("出荷伝票が完了済みか、状態が変わっています");
    const units=inspectionLedger(s),unit=units.find(u=>u.code===code);
    const a=allocation.exists?allocation.data():null;
    if(!unit || !a || a.kind!=="inspection" || a.slipId!==slipId || a.productId!==unit.productId || a.itemIndex!==unit.itemIndex || a.unitIndex!==unit.unitIndex)throw Error("この出荷指示書の検品JANではありません");
    if(unit.productId!==productId)throw Error("現品と検品JANの商品が一致しません");
    const product=await tx.get(db.collection(COLLECTION).doc(productId));
    if(!product.exists||!shippingPaperBox(product.data()))throw Error("この商品はJAN検品の対象外です");
    if(unit.used || a.used)throw Error("この検品JANは読み取り済みです。同じ番号は使えません");
    const inspectionUnits=units.map(u=>u.code===code?{...u,used:true,usedAt:Date.now(),usedBy:currentStaffName||""}:u);
    const changed={...s,inspectionUnits};const counts=inspectionCounts(changed);
    const items=s.items.map((item,i)=>({...item,checkedQty:counts[i],checked:counts[i]===Number(item.plannedQty)}));
    tx.update(reg,{used:true,usedAt:firebase.firestore.FieldValue.serverTimestamp(),usedBy:currentStaffName||""});
    tx.update(ref,{inspectionUnits,items,inspectionUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()});
    return {id:slipId,...changed,items};
  });
  updateInspectionLocal(result);return result;
}
function inspectionFailure(message) {pendingSlipScanCode=null;playWarningAlert();showToast(message);setSlipScanStatus(message,true);}
function handleSlipItemVerifyScan(text) {
  const slipId=openSlipId;
  const s=allSlips.find(s=>s.id===slipId);
  if(s?.type!=="out")return handleLegacySlipItemVerifyScan(text);
  inspectionScanQueue=inspectionScanQueue.then(()=>verifyOutgoingInspection(text,slipId)).catch(e=>{if(openSlipId===slipId)inspectionFailure(e.message||"検品結果を保存できませんでした。通信を確認してください");});
  return inspectionScanQueue;
}
async function verifyOutgoingInspection(text,slipId) {
  if(openSlipId!==slipId)throw Error("出荷伝票を開き直して読み取ってください");
  const s=allSlips.find(s=>s.id===slipId);
  if(!s || s.status!=="draft")throw Error("伝票は完了済みか、状態が変わっています");
  if(![1,2].includes(s.inspectionVersion))throw Error("先に「出荷指示書・検品JAN」を押して検品番号を発行してください");
  inspectionLedger(s);
  const raw=String(text).trim(),found=findInspectionCode(raw);
  let scan;
  if(found){
    if(found.slip.id!==slipId)throw Error("別の出荷指示書の検品JANです");
    if(found.unit.used)throw Error("この検品JANは読み取り済みです。同じ番号は使えません");
    scan={role:"inspection",productId:found.unit.productId,code:raw};
  } else {
    const parsed=extractScannedId(raw);
    if(parsed.type==="inspection")throw Error("出荷指示書に印刷した検品JANを読んでください。旧検品QRは使えません");
    const productId=resolveScannedProductId(raw);
    if(!productId || !s.items.some(i=>i.productId===productId))throw Error("この出荷伝票に含まれない商品です");
    scan={role:"product",productId};
  }
  if(!shippingRequiresInspection(s.items.find(i=>i.productId===scan.productId)))throw Error("この商品はJAN検品不要です。出荷数量を確認してください");
  const first=pendingSlipScanCode;
  if(!first){pendingSlipScanCode=scan;setSlipScanStatus(scan.role==="product"?"現品を確認しました。対応する検品JANを読んでください":"検品JANを確認しました。現品の商品JANを読んでください",false);playTone(660,60,"sine");return;}
  pendingSlipScanCode=null;
  if(first.role===scan.role)throw Error("現品の商品JANと検品JANを、1回ずつ読み取ってください");
  if(first.productId!==scan.productId)throw Error("現品と検品JANの商品が一致しません");
  const unit=scan.role==="inspection"?scan:first;
  const saved=await consumeInspectionUnit(slipId,unit.code,scan.productId);
  const counts=inspectionCounts(saved),match=saved.inspectionUnits.find(u=>u.code===unit.code),item=saved.items[match.itemIndex];
  const finished=outgoingInspectionFinished(saved);
  if(openSlipId===slipId){
    if(finished)playInspectionComplete();else playSuccessBeep();
    setSlipScanStatus(finished?"✅ 全数のJAN検品が完了しました。出荷確定・在庫に反映を押してください。":`✅ ${item.productName}：${counts[match.itemIndex]}/${item.plannedQty}${item.unit||""} 検品済み。次の現品を読んでください`,false);
  }
}
function makeInspectionSvg(code) {
  const bits=ean13Bits(code),ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg");
  for(const [key,value] of Object.entries({viewBox:"0 0 117 60",width:"35.1mm",height:"18mm",role:"img","aria-label":"検品専用バーコード "+code,"shape-rendering":"crispEdges"}))svg.setAttribute(key,value);
  const white=document.createElementNS(ns,"rect");
  for(const [k,v] of Object.entries({width:"117",height:"60",fill:"white"}))white.setAttribute(k,v);svg.appendChild(white);
  [...bits].forEach((bit,i)=>{if(bit!=="1")return;const bar=document.createElementNS(ns,"rect");
    for(const [k,v] of Object.entries({x:String(i+11),y:"0",width:"1",height:(i<3 || i>=45&&i<50 || i>=92)?"47":"43",fill:"black"}))bar.setAttribute(k,v);svg.appendChild(bar);
  });
  const number=document.createElementNS(ns,"text");
  for(const [k,v] of Object.entries({x:"58.5",y:"56","text-anchor":"middle","font-size":"8","font-family":"Arial, sans-serif",fill:"black"}))number.setAttribute(k,v);
  number.textContent=code;svg.appendChild(number);return svg;
}
function clearInspectionPaperSize(){document.getElementById("activeInspectionPaperStyle")?.remove();}
function applyInspectionPaperSize(){
  clearInspectionPaperSize();
  if(!document.body.classList.contains("slip-print") || document.getElementById("slipPrintSheet").dataset.inspection!=="1")return;
  const style=document.createElement("style");style.id="activeInspectionPaperStyle";
  style.textContent="@page {size:A4 portrait;margin:10mm;} @media print {html, body.slip-print, body.slip-print * {page:auto !important;}}";
  document.head.appendChild(style);
}
window.addEventListener("beforeprint",applyInspectionPaperSize);
window.addEventListener("afterprint",clearInspectionPaperSize);
function setInspectionTitle(heading, productName, details) {
  // 商品名末尾の色名まで先に表示し、検品数量は次の行に置く。
  const name = String(productName || "").replace(/\s+/g, " ").trim();
  heading.append(name, document.createElement("br"), details);
}
function appendInspectionCard(host,s,u) {
  const item=s.items[u.itemIndex],card=document.createElement("div");card.className="inspection-jan-card";
  const heading=document.createElement("div");heading.className="inspection-jan-heading";
  setInspectionTitle(heading, `${item.code||""} ${item.productName||""}`, `${u.unitIndex}/${item.plannedQty}（1個分）${u.used?"【検品済み】":""}`);
  card.appendChild(heading);if(item.remark){const instruction=document.createElement("div");instruction.className="inspection-jan-note";instruction.textContent="指定："+item.remark;card.appendChild(instruction);}card.appendChild(makeInspectionSvg(u.code));
  const note=document.createElement("div");note.className="inspection-jan-note";note.textContent="検品専用・販売不可 ／ 商品JANと組み合わせて1回だけ使用";card.appendChild(note);host.appendChild(card);
}
async function printOutgoingInspectionSheet(slipId) {
  await ensureSlipBarcode(slipId);
  const s=await ensureSlipInspection(slipId);
  if(openSlipId!==slipId)return;
  const sheet=document.getElementById("slipPrintSheet");
  sheet.dataset.inspection="1";sheet.innerHTML=buildCheckSheetHtml(s).replace("検品表（出荷）",s.items.some(shippingRequiresInspection)?"出荷指示書・個数検品":"出荷指示書");
  const instruction=document.createElement("p");instruction.textContent="紙製御み霊箱のみ：現品の商品JAN → この指示書の検品JANで1個確認。対象数量分を読み取ってください。同じ番号は再使用できません。その他の商品はJAN検品不要です。数量確認後、出荷確定で全明細の在庫を減らします。";
  const cards=document.createElement("div");cards.className="inspection-jan-cards";
  inspectionLedger(s).filter(u=>shippingRequiresInspection(s.items[u.itemIndex])).forEach(u=>appendInspectionCard(cards,s,u));sheet.appendChild(cards);sheet.appendChild(instruction);
  const qrHost=document.getElementById("printSheetQr");
  if(qrHost)renderSlipQr(qrHost,s.id);
  clearLabelPaperSize();document.body.classList.remove("label-print","work-print","order-print","prepared-print");document.body.classList.add("slip-print");
  applyInspectionPaperSize();setTimeout(()=>window.print(),150);
}
async function printOutgoingInspectionLabels(slipId) {
  const s=await ensureSlipInspection(slipId),grid=document.getElementById("qrBulkGrid");grid.className="brother-label-list";grid.replaceChildren();
  const printable=inspectionLedger(s).filter(u=>shippingRequiresInspection(s.items[u.itemIndex]));
  if(!printable.length)throw Error("JAN検品対象がありません。出荷指示書をご利用ください");
  for(const u of printable){
    const item=s.items[u.itemIndex],cell=document.createElement("div");cell.className="brother-pick-label inspection-jan-label";
    const title=document.createElement("div");
    setInspectionTitle(title, item.productName, `${u.unitIndex}/${item.plannedQty}${item.remark?"　指定："+item.remark:""}${u.used?" 検品済み":""}`);
    cell.appendChild(title);cell.appendChild(makeInspectionSvg(u.code));
    const note=document.createElement("div");note.textContent=`検品専用・販売不可　${s.slipNumber||""}`;cell.appendChild(note);grid.appendChild(cell);
  }
  finishBrotherLabels(grid,"pick","出荷検品JANシール（62×29mm）",printable.length);
  if([...grid.children].some(c=>c.scrollHeight>c.clientHeight || c.scrollWidth>c.clientWidth)) {
    document.getElementById("qrBulkPrintOkBtn").disabled=true;
    document.getElementById("qrBulkHint").textContent="文字が検品シールに収まりません。A4の出荷指示書をご利用ください。";
  }
}

// S1出荷指示依頼書：原本の4区画から、出荷先ごとの未検品伝票を作成する。
let s1ImportPlan=null,s1ImportGeneration=0,s1ImportBusy=false;
function s1Normalize(v){return String(v??"").normalize("NFKC").trim();}
function s1Name(v){return s1Normalize(v).replace(/\s+/g,"").toLowerCase();}
function s1ValidDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value;
}
function s1HeaderDate(title,fallback){
  const text=s1Normalize(title).split("出荷分")[0];
  let m=text.match(/令和\s*(元|\d+)\s*年\s*(\d+)\s*月\s*(\d+)\s*日/),year,month,day;
  if(m){year=(m[1]==="元"?1:Number(m[1]))+2018;month=Number(m[2]);day=Number(m[3]);}
  else {m=text.match(/(\d{4})\s*年\s*(\d+)\s*月\s*(\d+)\s*日/);if(m){year=Number(m[1]);month=Number(m[2]);day=Number(m[3]);}}
  if(!m){if(/\d|元/.test(text))throw Error("出荷日の記入が途中です。年月日を全て入力するか、日付欄を空欄にしてください");return fallback;}
  const date=String(year).padStart(4,"0")+"-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");
  if(!s1ValidDate(date))throw Error("出荷日が正しくありません："+title);return date;
}
function parseS1ShippingWorkbook(workbook,fallbackDate){
  if(!s1ValidDate(fallbackDate))throw Error("出荷日を入力してください");
  const sheet=workbook.Sheets?.["出荷指示依頼書"];
  if(!sheet)throw Error("「出荷指示依頼書」シートがありません");
  const end=Number((sheet["!ref"]||"").match(/\d+$/)?.[0]||31);
  if(end>10000)throw Error("シートの行数が多すぎます。指定の出荷依頼書を使用してください");
  const cell=(col,row)=>sheet[col+row];
  function value(col,row){const c=cell(col,row);if(c?.t==="e" || c?.f&&c.v===undefined)throw Error(col+row+"の数式結果を確認し、Excelで再計算・保存してください");return c?.v??"";}
  const configs=[{code:"0020",title:"A1",header:2,start:3,end:16,cols:["A","B","C","D"]},{code:"0160",title:"A17",header:18,start:19,end,cols:["A","B","C","D"]},{code:"0050",title:"G1",header:2,start:3,end:16,cols:["G","H","I","J"]},{code:"社内",title:"G17",header:18,start:19,end,cols:["G","H","I","J"]}];
  return configs.map(c=>{
    const title=s1Normalize(sheet[c.title]?.v),match=title.match(/出荷分\s*(0020|0160|0050|社内)\s*$/);
    if(!match || match[1]!==c.code)throw Error(c.title+"の出荷先見出しを確認してください（"+c.code+"）");
    const expected=["商品コード","jan","商品名","数量"];
    c.cols.forEach((col,i)=>{if(s1Name(value(col,c.header))!==expected[i])throw Error(col+c.header+"の見出しが異なります。元の4区画の形式で保存してください");});
    const postingDate=s1HeaderDate(title,fallbackDate),rows=[];
    for(let row=c.start;row<=c.end;row++){
      let raw=value(c.cols[3],row);if(s1Normalize(raw)==="")continue;
      let text=s1Normalize(raw);if(/^\d{1,3}(,\d{3})+$/.test(text))text=text.replace(/,/g,"");
      if(typeof raw==="boolean")throw Error(c.cols[3]+row+"の数量は整数で入力してください");
      const qty=inventoryQuantity(text,c.code+"・"+c.cols[3]+row+"の数量");if(!qty)continue;
      const code=s1Normalize(value(c.cols[0],row)),barcode=s1Normalize(value(c.cols[1],row)),name=s1Normalize(value(c.cols[2],row));
      if(!code || !barcode || !name)throw Error(c.code+"・"+row+"行目の商品コード・JAN・商品名を入力してください");
      if(!validEan13(barcode))throw Error(c.cols[1]+row+"のJAN番号が正しくありません");
      rows.push({code,barcode,name,qty,sourceRow:row,quantityCell:c.cols[3]+row});
    }
    return {destinationCode:c.code,postingDate,rows};
  });
}
function s1ProductState(p){return JSON.stringify([p.name||"",p.color||"",String(p.code||""),p.unit||"",p.price??null,p.barcode||"",[...(p.barcodeAliases||[])].sort()]);}
function s1DestinationFields(p,code){return {partner:p?.partner||p?.shipTo||code,partnerAddress:p?.partnerAddress||"",partnerTel:p?.partnerTel||"",shipTo:p?.shipTo||p?.partner||code};}
function s1DestinationState(p){return JSON.stringify(p?[p.partner||"",p.partnerAddress||"",p.partnerTel||"",p.shipTo||"",Number(p.revision||0)]:null);}
function matchS1Products(groups,products){
  const warnings=[],states={},mapped=[];
  for(const group of groups){
    const items=[],seen=new Set();
    for(const row of group.rows){
      const byCode=products.filter(p=>s1Normalize(p.code)===row.code),byJan=products.filter(p=>p.barcode===row.barcode||(p.barcodeAliases||[]).includes(row.barcode));
      if(byCode.length!==1)throw Error(group.destinationCode+"・"+row.sourceRow+"行：商品コード「"+row.code+"」が未登録か重複しています");
      const p=byCode[0];
      if(byJan.length!==1 || byJan[0].id!==p.id)throw Error(group.destinationCode+"・"+row.sourceRow+"行：商品コードとJANの登録先が一致しません");
      if(seen.has(p.id))throw Error(group.destinationCode+"：同じ商品が複数行あります。数量を1行にまとめてください");seen.add(p.id);
      const price=Number(p.price);if(p.price==null||!Number.isFinite(price)||price<0)throw Error("商品マスタの売価を確認してください："+p.name);
      if(s1Name(row.name)!==s1Name(p.name))warnings.push(group.destinationCode+"・"+row.sourceRow+"行：商品名の表記が異なります。コードとJANが一致した「"+p.name+"」で作成します。");
      states[p.id]=s1ProductState(p);
      items.push({productId:p.id,productName:p.name,code:String(p.code||""),unit:p.unit||"個",plannedQty:row.qty,checkedQty:0,checked:false,unitPrice:price,remark:""});
    }
    if(items.length){if(items.reduce((n,i)=>n+i.plannedQty,0)>INSPECTION_UNIT_LIMIT)throw Error(group.destinationCode+"の合計が300個を超えています。検品JANを発行できるよう依頼を分けてください");mapped.push({destinationCode:group.destinationCode,postingDate:group.postingDate,items});}
  }
  if(!mapped.length)throw Error("数量が入力されていません。D列・J列に出荷数量を入力し、Excelを保存してから選択してください（空欄・0は取り込みません）");
  const totals=new Map();mapped.forEach(g=>g.items.forEach(i=>totals.set(i.productId,(totals.get(i.productId)||0)+i.plannedQty)));
  for(const [id,qty] of totals){const p=products.find(p=>p.id===id);if(qty>Number(p.currentStock||0)-Number(p.reservedStock||0))warnings.push(p.name+"：今回の出荷合計"+qty+"が現在の利用可能在庫を超えています。在庫の減算可否は出荷確定時に再確認します。");}
  return {groups:mapped,states,warnings};
}
async function s1Digest(text){const bytes=new TextEncoder().encode(text);return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(x=>x.toString(16).padStart(2,"0")).join("");}
function clearS1ImportPreview(){s1ImportGeneration++;s1ImportPlan=null;document.getElementById("s1ImportApplyBtn").disabled=true;document.getElementById("s1ImportPreview").replaceChildren();document.getElementById("s1ImportStatus").textContent="";}
function setS1Busy(busy){s1ImportBusy=busy;for(const id of ["s1ImportFile","s1ImportDate","s1ImportReference","s1ImportPreviewBtn"])document.getElementById(id).disabled=busy;document.getElementById("s1ImportApplyBtn").disabled=busy||!s1ImportPlan;}
function showS1Preview(plan){
  const host=document.getElementById("s1ImportPreview");host.replaceChildren();
  for(const g of plan.groups){const box=document.createElement("div");box.className="s1-import-group";
    const heading=document.createElement("h4");heading.textContent=`出荷先 ${g.destinationCode} ／ ${g.destination.shipTo} ／ ${g.postingDate} ／ ${g.items.reduce((n,i)=>n+i.plannedQty,0)}個`;box.appendChild(heading);
    const table=document.createElement("table");table.className="slip-detail-table";table.innerHTML="<thead><tr><th>商品コード</th><th>商品名</th><th>出荷数</th><th>売価</th></tr></thead>";
    const body=document.createElement("tbody");g.items.forEach(i=>{const tr=document.createElement("tr");for(const text of [i.code,i.productName,String(i.plannedQty)+i.unit,"¥"+i.unitPrice.toLocaleString("ja-JP")]){const td=document.createElement("td");td.textContent=text;tr.appendChild(td);}body.appendChild(tr);});table.appendChild(body);box.appendChild(table);host.appendChild(box);
  }
  for(const message of plan.warnings){const p=document.createElement("p");p.className="s1-import-warning";p.textContent=message;host.appendChild(p);}
}
async function previewS1ShippingImport(){
  if(s1ImportBusy)return;clearS1ImportPreview();const generation=s1ImportGeneration;
  const file=document.getElementById("s1ImportFile").files[0],date=document.getElementById("s1ImportDate").value,reference=s1Normalize(document.getElementById("s1ImportReference").value);
  if(!file)return showToast("Excelファイルを選択してください");
  if(!reference || reference.length>100)return showToast("依頼番号を100文字以内で入力してください。同じ依頼の再取込を防ぐ番号です");
  if(file.size>20*1024*1024)return showToast("Excelファイルは20MB以下にしてください");
  if(typeof XLSX==="undefined")return showToast("Excel読込機能を読み込めませんでした。再読み込みしてください");
  setS1Busy(true);document.getElementById("s1ImportStatus").textContent="数量・商品・出荷先を照合しています…";
  try{
    const buffer=await file.arrayBuffer(),book=XLSX.read(buffer,{type:"array"}),parsed=parseS1ShippingWorkbook(book,date);
    const docs=await db.collection(COLLECTION).get({source:"server"}),products=docs.docs.map(d=>({id:d.id,...d.data()})),plan=matchS1Products(parsed,products);
    for(const group of plan.groups){
      const master=await db.collection(DESTINATIONS_COLLECTION).doc(group.destinationCode).get({source:"server"});
      group.masterState=s1DestinationState(master.exists?master.data():null);group.historyId=null;
      let destination=master.exists?master.data():null;
      if(!destination){const previous=await db.collection(SLIPS_COLLECTION).where("destinationCode","==",group.destinationCode).get({source:"server"});const history=previous.docs.map(d=>({id:d.id,...d.data()})).filter(s=>s.type==="out").sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));if(history.length){destination=history[0];group.historyId=history[0].id;group.historyState=s1DestinationState(destination);}}
      group.destination=s1DestinationFields(destination,group.destinationCode);
      if(!destination)plan.warnings.push(group.destinationCode+"：出荷先台帳・履歴がないため、出荷先名を「"+group.destinationCode+"」として作成します。住所は空欄です。");
      const key=await s1Digest(JSON.stringify(["S1-v1",reference,group.postingDate,group.destinationCode]));
      group.id="s1-"+key;group.slipNumber="SYK-S1-"+group.postingDate.replace(/-/g,"")+"-"+group.destinationCode+"-"+key.slice(0,8);
      const existing=await db.collection(SLIPS_COLLECTION).doc(group.id).get({source:"server"});
      if(existing.exists)throw Error(group.destinationCode+"：この依頼番号・出荷日の伝票は作成済みです（"+existing.data().slipNumber+"）。新しい依頼なら依頼番号を変更してください");
    }
    if(generation!==s1ImportGeneration)return;
    plan.reference=reference;plan.fileName=file.name;plan.sourceSheet="出荷指示依頼書";s1ImportPlan=plan;
    showS1Preview(plan);document.getElementById("s1ImportStatus").textContent=plan.groups.length+"件の出荷伝票を作成します。出荷先・日付・数量を確認して下の作成ボタンを押してください。";
  }catch(e){if(generation===s1ImportGeneration)document.getElementById("s1ImportStatus").textContent=e.message||"ファイルを読み込めませんでした";}
  finally{setS1Busy(false);}
}
async function commitS1ShippingImport(plan){
  if(!inventoryWritesAllowed())throw Error("現在は登録できません");
  const refs=plan.groups.map(g=>db.collection(SLIPS_COLLECTION).doc(g.id));
  await db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);
    const existing=[];for(const ref of refs)existing.push(await tx.get(ref));
    const products=new Map();for(const id of Object.keys(plan.states))products.set(id,await tx.get(db.collection(COLLECTION).doc(id)));
    const destinations=[];
    for(const g of plan.groups){const master=await tx.get(db.collection(DESTINATIONS_COLLECTION).doc(g.destinationCode));const history=g.historyId?await tx.get(db.collection(SLIPS_COLLECTION).doc(g.historyId)):null;destinations.push({master,history});}
    plan.groups.forEach((g,i)=>{
      if(existing[i].exists)throw Error(g.destinationCode+"の依頼は既に取り込まれています。伝票一覧を確認してください");
      const {master,history}=destinations[i];
      if(s1DestinationState(master.exists?master.data():null)!==g.masterState || g.historyId&&(!history.exists||s1DestinationState(history.data())!==g.historyState))throw Error(g.destinationCode+"の出荷先情報が変更されました。もう一度内容を確認してください");
      for(const item of g.items){const product=products.get(item.productId);if(!product?.exists||s1ProductState(product.data())!==plan.states[item.productId])throw Error(item.productName+"の商品情報が変更されました。もう一度内容を確認してください");}
    });
    const stamp=firebase.firestore.FieldValue.serverTimestamp();
    plan.groups.forEach((g,i)=>tx.set(refs[i],{type:"out",status:"draft",slipNumber:g.slipNumber,destinationCode:g.destinationCode,...g.destination,postingDate:g.postingDate,transactionType:"出荷",warehouse:"",orderNo:plan.reference,memo:"S1出荷指示依頼書から取込",items:g.items,staff:currentStaffName,createdAt:stamp,sourceImport:{format:"S1-v1",reference:plan.reference,fileName:plan.fileName,sheet:plan.sourceSheet}}));
  });
  return refs.map(r=>r.id);
}
async function applyS1ShippingImport(){
  if(s1ImportBusy||!s1ImportPlan)return;
  const plan=s1ImportPlan;if(!confirm(plan.groups.length+"件の出荷伝票を作成します。在庫は出荷確定時に反映します。よろしいですか？"))return;
  setS1Busy(true);
  try{await commitS1ShippingImport(plan);const count=plan.groups.length;clearS1ImportPreview();document.getElementById("s1ImportStatus").textContent=count+"件の出荷伝票を作成しました。一覧から開き、出荷指示書・検品JANを発行してください。";showToast(count+"件の出荷伝票を作成しました");}
  catch(e){clearS1ImportPreview();document.getElementById("s1ImportStatus").textContent=(e.message||"登録結果を確認できませんでした")+"\n伝票一覧を確認し、再実行する場合も同じ依頼番号を使用してください。";}
  finally{setS1Busy(false);}
}
function initS1ShippingImport(){
  const now=new Date();document.getElementById("s1ImportDate").value=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
  document.getElementById("s1ImportFile").addEventListener("change",()=>{clearS1ImportPreview();const file=document.getElementById("s1ImportFile").files[0];if(file)document.getElementById("s1ImportReference").value=file.name.replace(/\.[^.]+$/,"");});
  for(const id of ["s1ImportDate","s1ImportReference"])document.getElementById(id).addEventListener("input",clearS1ImportPreview);
  document.getElementById("s1ImportPreviewBtn").addEventListener("click",previewS1ShippingImport);
  document.getElementById("s1ImportApplyBtn").addEventListener("click",applyS1ShippingImport);
  auth.onAuthStateChanged(()=>{clearS1ImportPreview();});
}

// 納品書PDF読取。PDF本体は送信せず、端末内でページを描画・OCRする。
let invoicePdfBusy=false,invoicePdfGeneration=0,invoicePdfSource=null,invoicePdfPlan=null,invoiceLibraryPromise=null;
function invoiceText(v){return String(v??"").normalize("NFKC").trim();}
function invoiceDigits(v){return invoiceText(v).replace(/\s+/g,"").match(/^\d+$/)?.[0]||"";}
function invoiceOrderNumber(s){return s.customerOrderNo??(s.sourceImport?.format==="S1-v1"?"":s.orderNo||"");}
function invoiceTradeText(s){return [s.transactionType,s.transactionTypeName].filter(Boolean).join(" ／ ");}
function invoiceHandlingText(s){return [s.handlingCode,s.partner].filter(Boolean).join(" ／ ");}
function invoiceShipText(s){return [s.destinationCode,s.shipTo||s.partner].filter(Boolean).join(" ／ ");}
function parseInvoiceParty(text,label){
  let value=invoiceText(text).replace(new RegExp("^.*?"+label+"\\s*[:：]?\\s*"),"").replace(/[|｜]/g," ").trim();
  const end=value.match(/(?:様\s*)?(\d{3,12})\s*$/);
  return {code:end?end[1]:"",name:(end?value.slice(0,end.index):value).replace(/様\s*$/,"").replace(/\s+/g," ").trim()};
}
function parseInvoiceDate(text){
  const m=invoiceText(text).match(/\b(\d{2}|\d{4})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{1,2})\b/);
  if(!m)return "";let year=Number(m[1]);if(year<100)year+=2000;
  const value=year+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");return s1ValidDate(value)?value:"";
}
function parseInvoiceTsv(tsv,width,height){
  const rows=String(tsv||"").trim().split(/\r?\n/),head=(rows.shift()||"").split("\t"),idx=Object.fromEntries(head.map((k,i)=>[k,i]));
  if(!["text","level","left","top","width","height"].every(k=>k in idx))return [];
  return rows.flatMap(line=>{const a=line.split("\t"),text=a.slice(idx.text).join("\t").trim();
    if(Number(a[idx.level])!==5||!text)return[];
    const x=Number(a[idx.left])/width,y=Number(a[idx.top])/height,w=Number(a[idx.width])/width,h=Number(a[idx.height])/height;
    return [x,y,w,h].every(Number.isFinite)?[{text,x,y,w,h}]:[];
  });
}
function invoiceRegionText(words,[x,y,w,h]){
  return words.filter(a=>a.x+a.w/2>=x&&a.x+a.w/2<=x+w&&a.y+a.h/2>=y&&a.y+a.h/2<=y+h).sort((a,b)=>Math.abs(a.y-b.y)>.015?a.y-b.y:a.x-b.x).map(a=>a.text).join(" ");
}
function invoiceItemsFromWords(words){
  const candidates=words.filter(w=>w.x>=.105&&w.x<.179&&w.y>=.39&&w.y<.79&&/^\d{2,12}$/.test(invoiceText(w.text))).sort((a,b)=>a.y-b.y||a.x-b.x),anchors=[];
  for(const w of candidates){const center=w.y+w.h/2;let row=anchors.find(r=>Math.abs(r.y-center)<.012);if(!row){row={y:center,parts:[]};anchors.push(row);}row.parts.push(w);}
  return anchors.map(row=>{
    const at=(left,right)=>words.filter(w=>Math.abs(w.y+w.h/2-row.y)<.016&&w.x+w.w/2>=left&&w.x+w.w/2<right).sort((a,b)=>a.x-b.x).map(w=>w.text).join("");
    const price=invoiceText(at(.521,.607)).replace(/[,，¥￥\s]/g,"");
    return {code:row.parts.sort((a,b)=>a.x-b.x).map(w=>w.text).join(""),name:at(.18,.521),qty:invoiceDigits(at(.607,.681)),price:/^\d+(\.\d+)?$/.test(price)?price:""};
  }).slice(0,50);
}
const INVOICE_REGIONS={sourceNo:[.881,.128,.065,.021],transactionCode:[.116,.317,.037,.025],transactionName:[.179,.316,.136,.029],orderNo:[.398,.317,.035,.027],warehouse:[.317,.316,.029,.029],ship:[.111,.141,.482,.024],handling:[.111,.188,.482,.024]};
function invoiceExtractFields(words,text,regions={}){
  const r=key=>regions[key]??invoiceRegionText(words,INVOICE_REGIONS[key]);
  const ship=parseInvoiceParty(r("ship"),"出荷先"),handling=parseInvoiceParty(r("handling"),"取扱先");
  return {sourceNo:invoiceDigits(r("sourceNo")),transactionCode:invoiceDigits(r("transactionCode")),transactionName:invoiceText(r("transactionName")).replace(/[|｜]/g,"").trim(),orderNo:invoiceDigits(r("orderNo")),warehouse:invoiceDigits(r("warehouse")),shipCode:ship.code,shipName:ship.name,handlingCode:handling.code,handlingName:handling.name,postingDate:parseInvoiceDate(text),partnerAddress:"",partnerTel:""};
}
async function loadInvoiceLibraries(){
  if(invoiceLibraryPromise)return invoiceLibraryPromise;
  invoiceLibraryPromise=(async()=>{
    const pdfjs=await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
    return pdfjs;
  })().catch(e=>{invoiceLibraryPromise=null;throw e;});return invoiceLibraryPromise;
}
async function loadInvoiceOcr(){
  if(window.Tesseract)return window.Tesseract;
  await new Promise((resolve,reject)=>{const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js";script.async=true;const timer=setTimeout(()=>{script.remove();reject(Error("OCR機能の読込がタイムアウトしました"));},60000);script.onload=()=>{clearTimeout(timer);resolve();};script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error("OCR機能を読み込めませんでした。通信を確認してください"));};document.head.appendChild(script);});
  if(!window.Tesseract)throw Error("OCR機能を初期化できませんでした");return window.Tesseract;
}
function invoiceCrop(canvas,[x,y,w,h]){
  const out=document.createElement("canvas"),padding=20;
  const width=Math.max(1,Math.round(w*canvas.width)),height=Math.max(1,Math.round(h*canvas.height));out.width=width+padding*2;out.height=height+padding*2;
  const ctx=out.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(canvas,Math.round(x*canvas.width),Math.round(y*canvas.height),width,height,padding,padding,width,height);return out;
}
function invoiceFieldIds(){return {sourceNo:"pdfInvoiceSourceNo",transactionCode:"pdfInvoiceTransactionCode",transactionName:"pdfInvoiceTransactionName",orderNo:"pdfInvoiceOrderNo",shipCode:"pdfInvoiceShipCode",shipName:"pdfInvoiceShipName",handlingCode:"pdfInvoiceHandlingCode",handlingName:"pdfInvoiceHandlingName",deliveryDate:"pdfInvoiceDeliveryDate",deliveryTime:"pdfInvoiceDeliveryTime",postingDate:"pdfInvoicePostingDate",warehouse:"pdfInvoiceWarehouse",partnerAddress:"pdfInvoiceAddress",partnerTel:"pdfInvoiceTel"};}
function invoiceActionMessage(message,error=false,scroll=false){
  document.getElementById("pdfInvoiceStatus").textContent=message;
  const status=document.getElementById("pdfInvoiceActionStatus");
  status.textContent=message;status.hidden=!message;
  status.className=error?"invoice-action-error":"invoice-action-info";
  if(scroll)status.scrollIntoView?.({block:"nearest",behavior:"smooth"});
}
function invalidateInvoicePlan(){invoicePdfPlan=null;document.getElementById("pdfInvoiceSaveBtn").disabled=invoicePdfBusy;document.getElementById("pdfInvoiceActionStatus").textContent="";document.getElementById("pdfInvoiceActionStatus").hidden=true;document.getElementById("pdfInvoiceConfirmed").checked=false;document.getElementById("pdfInvoicePreview").textContent="";}
function clearInvoicePdf(){
  invoicePdfGeneration++;invoicePdfSource={format:"manual-v1"};invalidateInvoicePlan();
  for(const kind of Object.keys(manualLookupKinds)){manualLookupEpoch[kind]++;clearTimeout(manualLookupTimers[kind]);manualLookupMessage(kind,"");}
  document.getElementById("pdfInvoiceForm").hidden=false;document.getElementById("pdfInvoiceItems").replaceChildren();
  for(const id of Object.values(invoiceFieldIds()))document.getElementById(id).value="";
  document.getElementById("pdfInvoicePostingDate").value=todayDateInputValue();
  document.getElementById("pdfInvoiceWarehouse").value="01";
  document.getElementById("manualManagementNumber").value="";
  document.getElementById("pdfInvoiceStatus").textContent="";appendInvoiceItem();
}
function setInvoiceBusy(busy){invoicePdfBusy=busy;for(const id of ["pdfInvoiceValidateBtn","pdfInvoiceAddItemBtn"])document.getElementById(id).disabled=busy;document.getElementById("pdfInvoiceForm").disabled=busy;document.getElementById("manualNewBtn").disabled=busy;const save=document.getElementById("pdfInvoiceSaveBtn");save.disabled=busy;save.textContent=busy?"処理中…":"確認した内容で出荷伝票を作成";}
function syncInvoiceItemName(tr,forcePrice=false){
  const fields=Object.fromEntries([...tr.querySelectorAll("input[data-field]")].map(input=>[input.dataset.field,input]));
  const status=tr.querySelector(".invoice-code-status");
  if(!fields.code||!fields.name||!status)return false;
  const code=invoiceText(fields.code.value).toUpperCase();
  const products=typeof allProducts!=="undefined"?allProducts:[];
  const matches=code?products.filter(p=>invoiceText(p.code).toUpperCase()===code):[];
  if(tr.dataset.variantCode!==code){tr.dataset.variantCode=code;tr.dataset.productId="";tr.dataset.variantRequired="";}
  if(matches.length>1 || (tr.dataset.productId&&!matches.some(p=>p.id===tr.dataset.productId)))tr.dataset.variantRequired=code;
  const needsChoice=matches.length>1 || (!!code&&tr.dataset.variantRequired===code);
  const selected=needsChoice?matches.find(p=>p.id===tr.dataset.productId):matches[0];
  const chooser=tr.querySelector(".invoice-variant-select");
  if(chooser){
    chooser.replaceChildren();
    const prompt=document.createElement("option");prompt.value="";prompt.textContent="色・商品を選択してください";chooser.appendChild(prompt);
    matches.forEach(p=>{const option=document.createElement("option");option.value=p.id;option.textContent=`${p.color||"色未分離"}｜${p.name}（JAN：${p.barcode||"未登録"}）`;chooser.appendChild(option);});
    chooser.hidden=!needsChoice;chooser.disabled=!needsChoice;chooser.value=selected?.id||"";
  }
  const name=selected?String(selected.name||""):"";
  const id=selected?.id||"";
  let priceChanged=false;
  if(fields.price){
    const before=fields.price.value;
    const price=selected?selected.price:null;
    const valid=price!==null&&price!==undefined&&String(price).trim()!==""&&Number.isFinite(Number(price))&&Number(price)>=0;
    if(forcePrice||!selected||!before||before===tr.dataset.autoPrice){
      fields.price.value=valid?String(Number(price)):"";
      tr.dataset.autoPrice=fields.price.value;
    }
    priceChanged=before!==fields.price.value;
  }
  const changed=priceChanged || fields.name.value!==name || (tr.dataset.productId||"")!==id;
  fields.name.value=name;tr.dataset.productId=id;
  status.textContent=!code?"商品コードを入力してください":selected?"商品一覧と一致しました":matches.length?"色・商品を選択してください":"商品一覧に一致するコードがありません";
  status.className="invoice-code-status "+(selected?"invoice-code-found":"invoice-code-missing");
  return changed;
}
function refreshInvoiceProductNames(){
  const host=document.getElementById("pdfInvoiceItems");if(!host)return;
  let changed=false;host.querySelectorAll(".pdf-invoice-item").forEach(tr=>{if(syncInvoiceItemName(tr))changed=true;});
  if(changed)invalidateInvoicePlan();
}
function appendInvoiceItem(row={}){
  const tr=document.createElement("tr");tr.className="pdf-invoice-item";
  for(const [key,label] of [["code","商品コード"],["name","商品名"],["price","単価"],["qty","数量"]]){const td=document.createElement("td"),input=document.createElement("input");input.type="text";input.dataset.field=key;input.value=String(row[key]??"");input.setAttribute("aria-label",label);input.placeholder=label;input.addEventListener("input",()=>{invalidateInvoicePlan();if(key==="code")syncInvoiceItemName(tr,true);});
    if(key==="code")input.addEventListener("change",()=>{invalidateInvoicePlan();syncInvoiceItemName(tr,true);});
    if(key==="price"){input.placeholder="商品コードから自動入力";input.title="商品一覧の単価を自動入力します。手動修正もできます。入力済みの単価は、商品を変更するまでは保持します。";}
    if(key==="name"){input.placeholder="商品コードから自動表示";input.title="商品一覧から自動表示します";input.readOnly=true;}
    td.appendChild(input);
    if(key==="name"){
      const chooser=document.createElement("select");chooser.className="invoice-variant-select";chooser.setAttribute("aria-label","色・商品を選択");chooser.hidden=true;
      chooser.addEventListener("change",()=>{tr.dataset.productId=chooser.value;syncInvoiceItemName(tr,true);invalidateInvoicePlan();});td.appendChild(chooser);
    }
    if(key==="code"){const status=document.createElement("small");status.className="invoice-code-status";status.setAttribute("role","status");status.setAttribute("aria-live","polite");td.appendChild(status);}
    tr.appendChild(td);}
  const td=document.createElement("td"),remove=document.createElement("button");remove.type="button";remove.textContent="削除";remove.addEventListener("click",()=>{tr.remove();invalidateInvoicePlan();});td.appendChild(remove);tr.appendChild(td);document.getElementById("pdfInvoiceItems").appendChild(tr);
  syncInvoiceItemName(tr);
  const fields=Object.fromEntries([...tr.querySelectorAll("input[data-field]")].map(i=>[i.dataset.field,i]));
  fields.code.addEventListener("keydown",e=>{if(e.key!=="Enter")return;e.preventDefault();syncInvoiceItemName(tr,true);const chooser=tr.querySelector(".invoice-variant-select");if(chooser&&!chooser.hidden&&!tr.dataset.productId)chooser.focus();else (fields.price.value?fields.qty:fields.price).focus();});
  fields.qty.addEventListener("keydown",e=>{if(e.key!=="Enter")return;e.preventDefault();if(!fields.code.value||!fields.price.value||!/^\d+$/.test(invoiceText(fields.qty.value))||Number(fields.qty.value)<1){invoiceActionMessage("商品コード・単価と1以上の数量を入力してください",true);return;}appendInvoiceItem();const rows=document.getElementById("pdfInvoiceItems").querySelectorAll(".pdf-invoice-item");rows[rows.length-1].querySelector('input[data-field="code"]').focus();invalidateInvoicePlan();});
}
function collectInvoiceForm(){
  const fields=Object.fromEntries(Object.entries(invoiceFieldIds()).map(([key,id])=>[key,invoiceText(document.getElementById(id).value)]));
  const rows=[...document.getElementById("pdfInvoiceItems").querySelectorAll(".pdf-invoice-item")].map(tr=>({...Object.fromEntries([...tr.querySelectorAll("input[data-field]")].map(i=>[i.dataset.field,invoiceText(i.value)])),productId:tr.dataset.productId||""}));
  return {fields,rows:rows.filter(r=>Object.values(r).some(value=>invoiceText(value)))};
}
function invoiceFormSignature(){return JSON.stringify(collectInvoiceForm());}
function validateInvoiceData(input){
  const f={...input.fields,deliveryDate:invoiceText(input.fields.deliveryDate),deliveryTime:invoiceText(input.fields.deliveryTime)};
  if(f.deliveryDate&&!s1ValidDate(f.deliveryDate))throw Error("配達指定日を確認してください");
  if(f.deliveryTime.length>80)throw Error("指定時間は80文字以内で入力してください");
  if(!/^[A-Za-z0-9_-]{1,40}$/.test(f.sourceNo))throw Error("納品書の伝票番号を確認してください");
  if(!/^\d{3}$/.test(f.transactionCode))throw Error("取引区分は050など3桁の数字で入力してください");
  if(!s1ValidDate(f.postingDate))throw Error("計上日を確認してください");
  if(!f.transactionName)throw Error("取引区分名を入力してください");
  const destinationCode=normalizeDestinationCode(f.shipCode),handlingCode=normalizeDestinationCode(f.handlingCode);
  if(!f.shipName||!f.handlingName)throw Error("出荷先名と取扱先名を入力してください");
  if(!input.rows.length)throw Error("商品明細を追加してください");
  const missing=[];input.rows.forEach((r,i)=>{for(const [field,label] of [["code","商品コード"],["qty","数量"],["price","単価"]])if(!invoiceText(r[field]))missing.push("明細"+(i+1)+"の"+label);});
  if(missing.length)throw Error("未入力の項目があります：\n"+missing.join("、")+"\n入力後、もう一度照合してください。");
  const rows=input.rows.map((r,index)=>{const qty=inventoryQuantity(r.qty,"明細"+(index+1)+"の数量");if(!qty||!r.code)throw Error("各明細の商品コードと1以上の数量を入力してください");const raw=r.price.replace(/[,，¥￥\s]/g,"");if(!/^\d+(\.\d+)?$/.test(raw)||!Number.isFinite(Number(raw)))throw Error("各明細の単価を確認してください");return {...r,qty,price:Number(raw)};});
  if(rows.reduce((n,r)=>n+r.qty,0)>INSPECTION_UNIT_LIMIT)throw Error("検品できる数量は1伝票300個までです");
  return {fields:{...f,shipCode:destinationCode,handlingCode},rows};
}
async function prepareInvoiceImport(input,source){
  source=source||{format:"manual-v1"};const checked=validateInvoiceData(input);
  const docs=await db.collection(COLLECTION).get({source:"server"}),products=docs.docs.map(d=>({id:d.id,...d.data()})),states={},seen=new Set();
  const items=checked.rows.map(r=>{const matches=products.filter(p=>invoiceText(p.code).toUpperCase()===invoiceText(r.code).toUpperCase());const p=r.productId?matches.find(p=>p.id===r.productId):matches.length===1?matches[0]:null;if(!p)throw Error("商品コード「"+r.code+"」の色・商品を選択してください。未登録の場合は商品登録をしてください");const rowKey=p.id;if(seen.has(rowKey))throw Error("同じ商品が複数行あります。数量を1行にまとめてください");seen.add(rowKey);states[p.id]=s1ProductState(p);return {productId:p.id,productName:p.name,code:String(p.code),unit:p.unit||"個",plannedQty:r.qty,checkedQty:0,checked:false,unitPrice:r.price,remark:"",sourceProductName:r.name};});
  const f=checked.fields,masters=await prepareManualMasters(f),key=await s1Digest(JSON.stringify(["invoice-pdf-v1",f.postingDate.slice(0,4),f.sourceNo])),id="pdf-"+key;
  const existing=await db.collection(SLIPS_COLLECTION).doc(id).get({source:"server"});if(existing.exists)throw Error("同じ年・伝票番号の納品書は登録済みです。既存の出荷伝票を確認してください");
  return {id,fields:f,items,states,masters,source:{...source},slipNumber:f.sourceNo};
}
async function confirmInvoiceRead(){
  if(invoicePdfBusy)return;invalidateInvoicePlan();setInvoiceBusy(true);
  try{const signature=invoiceFormSignature(),plan=await prepareInvoiceImport(collectInvoiceForm(),invoicePdfSource);if(signature!==invoiceFormSignature())throw Error("入力内容が変わりました。もう一度確認してください");plan.formSignature=signature;invoicePdfPlan=plan;const f=plan.fields;document.getElementById("pdfInvoicePreview").textContent=`伝票番号：${f.sourceNo}\n取引区分：${f.transactionCode} ${f.transactionName}\n受注№：${f.orderNo||"未記入"}\n出荷先：${f.shipCode} ${f.shipName}\n取扱先：${f.handlingCode} ${f.handlingName}\n計上日：${f.postingDate}\n配達指定日：${f.deliveryDate||"指定なし"}\n指定時間：${f.deliveryTime||"指定なし"}\n`+plan.items.map(i=>`${i.code} ${i.productName}　${i.plannedQty}${i.unit}　単価¥${i.unitPrice.toLocaleString()}`).join("\n");invoiceActionMessage("登録商品の名称・単価とコード台帳を照合しました。登録予定内容を確認し、確認チェックを入れて作成してください。",false,true);}
  catch(e){invoiceActionMessage(e.message||"照合できませんでした",true,true);}
  finally{setInvoiceBusy(false);}
}
async function commitInvoiceImport(plan){
  if(!inventoryWritesAllowed())throw Error("現在は登録できません");const ref=db.collection(SLIPS_COLLECTION).doc(plan.id);
  await db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);const existing=await tx.get(ref);if(existing.exists)throw Error("この納品書は既に登録されています");
    for(const [id,state] of Object.entries(plan.states)){const doc=await tx.get(db.collection(COLLECTION).doc(id));if(!doc.exists||s1ProductState(doc.data())!==state)throw Error("商品情報が変わりました。もう一度登録内容を確認してください");}
    const masterReads=await readManualMasters(tx,plan.masters);
    const f=plan.fields;
    writeManualMasters(tx,masterReads,f);
    tx.set(ref,{type:"out",status:"draft",slipNumber:plan.slipNumber,sourceSlipNumber:f.sourceNo,transactionType:f.transactionCode,transactionTypeName:f.transactionName,orderNo:f.orderNo,customerOrderNo:f.orderNo,destinationCode:f.shipCode,shipTo:f.shipName,handlingCode:f.handlingCode,partner:f.handlingName,partnerAddress:f.partnerAddress,partnerTel:f.partnerTel,postingDate:f.postingDate,warehouse:f.warehouse,deliveryDate:f.deliveryDate,deliveryTime:f.deliveryTime,memo:plan.source.format==="manual-v1"?"手入力で確認して作成":"納品書PDFから読取・確認して作成",items:plan.items,staff:currentStaffName,createdAt:firebase.firestore.FieldValue.serverTimestamp(),sourceImport:plan.source.format==="manual-v1"?{format:"manual-v1"}:{format:"invoice-pdf-v1",fileName:plan.source.fileName,digest:plan.source.digest,page:plan.source.page}});
  });return ref.id;
}
async function saveInvoiceImport(){
  if(invoicePdfBusy)return;
  if(!invoicePdfPlan){
    await confirmInvoiceRead();
    if(invoicePdfPlan)invoiceActionMessage("商品マスタとの照合が完了しました。登録予定内容を確認し、確認チェックを入れて、もう一度作成ボタンを押してください。",false,true);
    return;
  }
  const plan=invoicePdfPlan;
  if(plan.formSignature!==invoiceFormSignature()){
    invalidateInvoicePlan();invoiceActionMessage("入力内容が変わりました。もう一度「修正内容を商品マスタと照合」を押してください。",true,true);return;
  }
  if(!document.getElementById("pdfInvoiceConfirmed").checked){
    invoiceActionMessage("登録予定内容の確認チェックを入れてください。",true,true);return;
  }
  setInvoiceBusy(true);invoiceActionMessage("出荷伝票を保存しています…");
  try{await commitInvoiceImport(plan);invoicePdfPlan=null;document.getElementById("pdfInvoiceConfirmed").checked=false;invoiceActionMessage("出荷伝票を作成しました。一覧から開いて出荷指示書を印刷できます。在庫は出荷確定時に反映します。",false,true);showToast("出荷伝票を作成しました");}
  catch(e){invalidateInvoicePlan();invoiceActionMessage((e.message||"登録結果を確認できませんでした")+"。再実行前に伝票一覧を確認してください。",true,true);}
  finally{setInvoiceBusy(false);}
}
function initInvoicePdfImport(){
  for(const id of Object.values(invoiceFieldIds()))document.getElementById(id).addEventListener("input",invalidateInvoicePlan);
  document.getElementById("pdfInvoiceAddItemBtn").addEventListener("click",()=>{appendInvoiceItem();invalidateInvoicePlan();});
  document.getElementById("pdfInvoiceValidateBtn").addEventListener("click",confirmInvoiceRead);
  document.getElementById("pdfInvoiceSaveBtn").addEventListener("click",saveInvoiceImport);
  initManualShipping();clearInvoicePdf();
  auth.onAuthStateChanged(()=>clearInvoicePdf());
}

// 手入力伝票のコード台帳。既存の出荷先コレクション内で種類を分けて保存する。
const manualLookupKinds={
  ship:{code:'pdfInvoiceShipCode',name:'pdfInvoiceShipName',label:'出荷先',history:'destinationCode',value:'shipTo'},
  handling:{code:'pdfInvoiceHandlingCode',name:'pdfInvoiceHandlingName',label:'取扱先',history:'handlingCode',value:'partner'},
  trade:{code:'pdfInvoiceTransactionCode',name:'pdfInvoiceTransactionName',label:'取引区分',history:'transactionType',value:'transactionTypeName'}
};
let manualCacheGeneration=0;
let manualLookupEpoch={ship:0,handling:0,trade:0},manualLookupTimers={},manualCodeCache=[];
function manualCode(kind,raw){
  const value=invoiceText(raw).toUpperCase();
  if(kind==='trade'){if(!/^\d{3}$/.test(value))throw Error('取引区分コードは3桁の数字で入力してください');return value;}
  return normalizeDestinationCode(value);
}
function manualMasterRef(kind,code){return db.collection(DESTINATIONS_COLLECTION).doc(kind==='ship'?code:kind+':'+code);}
function manualMasterName(kind,data){return invoiceText(kind==='ship'?(data.shipTo||data.partner):kind==='handling'?(data.name||data.partner):(data.name||data.transactionTypeName));}
function manualMasterState(data){return JSON.stringify(data?[data.kind||'',data.code||'',data.name||'',data.shipTo||'',data.partner||'',data.partnerAddress||'',data.partnerTel||'',Number(data.revision||0)]:null);}
async function resolveManualCode(kind,code){
  const doc=await manualMasterRef(kind,code).get({source:'server'});
  if(doc.exists)return {data:doc.data(),state:manualMasterState(doc.data()),fromHistory:false};
  const config=manualLookupKinds[kind];
  const history=await db.collection(SLIPS_COLLECTION).where(config.history,'==',code).get({source:'server'});
  const rows=history.docs.map(d=>d.data()).filter(s=>s.type==='out'&&invoiceText(s[config.value]));
  rows.sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)||(b.createdAt?.nanoseconds||0)-(a.createdAt?.nanoseconds||0));
  if(!rows.length)return {data:null,state:manualMasterState(null),fromHistory:false};
  const latest=rows[0],sameTime=rows.filter(s=>(s.createdAt?.seconds||0)===(latest.createdAt?.seconds||0)&&(s.createdAt?.nanoseconds||0)===(latest.createdAt?.nanoseconds||0));
  if(new Set(sameTime.map(s=>invoiceText(s[config.value]))).size>1)throw Error('このコードの履歴に異なる名称があります。正しい名称で台帳へ登録してください');
  return {data:{name:latest[config.value],shipTo:kind==='ship'?latest.shipTo:undefined,partner:latest.partner||'',partnerAddress:kind==='handling'?latest.partnerAddress||'':'',partnerTel:kind==='handling'?latest.partnerTel||'':''},state:manualMasterState(null),fromHistory:true};
}
function manualLookupMessage(kind,text){document.getElementById('manual-'+kind+'-status').textContent=text;}
function manualNameInputs(kind){const c=manualLookupKinds[kind];return [c.name,...(kind==='handling'?['pdfInvoiceAddress','pdfInvoiceTel']:[])];}
async function lookupManualCode(kind){
  const c=manualLookupKinds[kind],input=document.getElementById(c.code),generation=++manualLookupEpoch[kind];
  let code;try{code=manualCode(kind,input.value);}catch(e){manualLookupMessage(kind,e.message);return;}
  const ids=manualNameInputs(kind),signature=JSON.stringify(ids.map(id=>document.getElementById(id).value));
  manualLookupMessage(kind,'検索しています…');
  try{
    const result=await resolveManualCode(kind,code);
    if(generation!==manualLookupEpoch[kind]||invoiceText(input.value).toUpperCase()!==code)return;
    if(signature!==JSON.stringify(ids.map(id=>document.getElementById(id).value))){manualLookupMessage(kind,'検索中に手入力されたため上書きしていません。再検索する場合はコードを入力し直してください。');return;}
    if(!result.data){manualLookupMessage(kind,'未登録です。名称を手入力してください。伝票作成時にコードと名称を登録します。');return;}
    const name=manualMasterName(kind,result.data);
    if(!name)throw Error('登録名称が空です。台帳の内容を確認してください');
    input.value=code;document.getElementById(c.name).value=name;
    if(kind==='handling'){document.getElementById('pdfInvoiceAddress').value=result.data.partnerAddress||'';document.getElementById('pdfInvoiceTel').value=result.data.partnerTel||'';}
    invalidateInvoicePlan();manualLookupMessage(kind,result.fromHistory?'過去の伝票から表示しました。作成時に台帳へ登録します。':'登録済みの名称を表示しました。');
  }catch(e){if(generation===manualLookupEpoch[kind])manualLookupMessage(kind,e.message||'検索できません。通信状態を確認してください。');}
}
function manualMasterPayload(kind,code,name,fields){
  const common={kind,code,name,revision:1,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:currentStaffName};
  if(kind==='ship')return {...common,shipTo:name,partner:name,partnerAddress:'',partnerTel:''};
  if(kind==='handling')return {...common,partner:name,partnerAddress:fields.partnerAddress||'',partnerTel:fields.partnerTel||''};
  return common;
}
async function addManualCode(kind){
  if(invoicePdfBusy||!inventoryWritesAllowed())return;
  const c=manualLookupKinds[kind],fields=collectInvoiceForm().fields;
  let code,name;try{code=manualCode(kind,document.getElementById(c.code).value);name=invoiceText(document.getElementById(c.name).value);if(!name)throw Error(c.label+'名を入力してください');}catch(e){manualLookupMessage(kind,e.message);return;}
  ++manualLookupEpoch[kind];clearTimeout(manualLookupTimers[kind]);
  setInvoiceBusy(true);manualLookupMessage(kind,'登録しています…');
  try{
    const ref=manualMasterRef(kind,code);
    await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const doc=await tx.get(ref);if(doc.exists){if(manualMasterName(kind,doc.data())!==name)throw Error('このコードには別の名称が登録されています。検索し直してください');return;}tx.set(ref,manualMasterPayload(kind,code,name,fields));});
    invalidateInvoicePlan();manualLookupMessage(kind,'登録しました。次回から同じコードで検索できます。');
    await refreshManualCodeLists();
  }catch(e){manualLookupMessage(kind,e.message||'登録できません。通信状態と権限を確認してください。');}
  finally{setInvoiceBusy(false);}
}
async function prepareManualMasters(fields){
  const entries=[];
  for(const [kind,code,name] of [['ship',fields.shipCode,fields.shipName],['handling',fields.handlingCode,fields.handlingName],['trade',fields.transactionCode,fields.transactionName]]){
    const normalized=manualCode(kind,code),doc=await manualMasterRef(kind,normalized).get({source:'server'});
    if(doc.exists&&manualMasterName(kind,doc.data())!==name)throw Error(manualLookupKinds[kind].label+'コード「'+normalized+'」は別の名称で登録されています。コードで検索し直してください');
    entries.push({kind,code:normalized,name,state:manualMasterState(doc.exists?doc.data():null)});
  }
  return entries;
}
async function readManualMasters(tx,entries){
  const result=[];
  for(const entry of entries){const ref=manualMasterRef(entry.kind,entry.code),doc=await tx.get(ref);if(manualMasterState(doc.exists?doc.data():null)!==entry.state)throw Error('コード台帳が変更されています。もう一度照合してください');result.push({entry,ref,exists:doc.exists});}
  return result;
}
function writeManualMasters(tx,reads,fields){for(const {entry,ref,exists} of reads)if(!exists)tx.set(ref,manualMasterPayload(entry.kind,entry.code,entry.name,fields));}
function renderManualCodeLists(){
  const history=[...(typeof allSlips==='undefined'?[]:allSlips)].sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
  for(const kind of Object.keys(manualLookupKinds)){
    const config=manualLookupKinds[kind],values=new Map();
    for(const s of history)if(s.type==='out'&&s[config.history]&&s[config.value]&&!values.has(String(s[config.history])))values.set(String(s[config.history]),s[config.value]);
    for(const data of manualCodeCache){if((kind==='ship'&&!data.kind)||(data.kind===kind)){const name=manualMasterName(kind,data);if(data.code&&name)values.set(data.code,name);}}
    const list=document.getElementById('manual-'+kind+'-list');list.replaceChildren();
    for(const [code,name] of [...values].sort(([a],[b])=>a.localeCompare(b))){const option=document.createElement('option');option.value=code;option.textContent=name;list.appendChild(option);}
  }
  const warehouses=new Set(['01']);history.forEach(s=>{if(s.warehouse)warehouses.add(String(s.warehouse));});
  const list=document.getElementById('manual-warehouse-list');list.replaceChildren();for(const value of warehouses){const option=document.createElement('option');option.value=value;list.appendChild(option);}
}
async function refreshManualCodeLists(){
  const generation=++manualCacheGeneration;
  try{const docs=await db.collection(DESTINATIONS_COLLECTION).get({source:'server'});if(generation!==manualCacheGeneration)return;manualCodeCache=docs.docs.map(d=>({...d.data(),code:d.data().code||d.id}));renderManualCodeLists();}catch(e){console.error('コード候補を取得できませんでした',e);}
}
function openManualShippingForm(){
  const panel=document.getElementById('pdfInvoicePanel');panel.open=true;
  panel.scrollIntoView?.({block:'start',behavior:'smooth'});document.getElementById('pdfInvoiceShipCode').focus();
}
function syncManualManagementNumber(){document.getElementById('manualManagementNumber').value=document.getElementById('pdfInvoiceSourceNo').value;}
function initManualShipping(){
  document.getElementById('manualNewBtn').addEventListener('click',()=>{clearInvoicePdf();openManualShippingForm();});
  document.getElementById('pdfInvoiceSourceNo').addEventListener('input',syncManualManagementNumber);
  for(const [kind,c] of Object.entries(manualLookupKinds)){
    const input=document.getElementById(c.code);input.addEventListener('input',()=>{
      ++manualLookupEpoch[kind];clearTimeout(manualLookupTimers[kind]);manualNameInputs(kind).forEach(id=>document.getElementById(id).value='');invalidateInvoicePlan();
      manualLookupMessage(kind,'');if(input.value.trim())manualLookupTimers[kind]=setTimeout(()=>lookupManualCode(kind),350);
    });
    input.addEventListener('change',()=>{clearTimeout(manualLookupTimers[kind]);if(input.value.trim())lookupManualCode(kind);});
    if(kind==='trade'){
      document.getElementById('manual-'+kind+'-lookup').addEventListener('click',()=>{clearTimeout(manualLookupTimers[kind]);lookupManualCode(kind);});
      document.getElementById('manual-'+kind+'-add').addEventListener('click',()=>addManualCode(kind));
    }else{
      input.addEventListener('keydown',async event=>{if(event.key!=='Enter'||event.isComposing)return;event.preventDefault();clearTimeout(manualLookupTimers[kind]);await lookupManualCode(kind);if(document.activeElement===input)document.getElementById(c.name).focus();});
      document.getElementById(c.name).addEventListener('keydown',event=>{if(event.key!=='Enter'||event.isComposing)return;event.preventDefault();document.getElementById(kind==='handling'?'pdfInvoiceSourceNo':'pdfInvoicePostingDate').focus();});
    }
  }
  auth.onAuthStateChanged(user=>{manualCacheGeneration++;manualCodeCache=[];renderManualCodeLists();if(user)refreshManualCodeLists();});
}

// 防災斡旋：商品・現在庫は通常在庫と共通。旧独立在庫は自動合算しない。
const disasterChannels=['斡旋防災','売掛','ネット','前受','代引き','お供え'];
let disasterRecords=[],disasterUnsubscribe=null,disasterBusy=false,disasterCart=[],disasterToken='',disasterMode='sale';
let festivalExcelPlan=null,festivalExcelBusy=false,festivalExcelGeneration=0;
function categoryLabel(value){return value==='非常用品'?'防災用品':value||'';}
function disasterEligible(p){return categoryLabel(p.category)==='防災用品';}
function disasterCode(value){return String(value??'').normalize('NFKC').trim().toUpperCase();}
function disasterMasterState(p){return JSON.stringify([p.name||'',p.code||'',p.category||'',p.unit||'',p.price??null,p.disasterPackSize??null,p.disasterBoxPrice??null,p.disasterPurchaseBoxPrice??null,p.purchasePrice??null]);}
function disasterId(){return crypto.randomUUID();}
function disasterQ(value,label){return inventoryQuantity(value,label);}
function disasterQuantity(boxes,loose,pack){const b=disasterQ(boxes,'箱数'),n=disasterQ(loose,'ばら数量'),size=disasterQ(pack,'1箱の入数');if(size<1)throw Error('入数は1以上で入力してください');const total=b*size+n;if(!Number.isSafeInteger(total)||total<1)throw Error('数量は1以上の整数で入力してください');return {boxQty:b,looseQty:n,packSize:size,qty:total};}
function disasterMoney(value,label){const n=Number(value);if(value===''||!Number.isFinite(n)||n<0||n>1e12)throw Error(label+'を0以上で入力してください');return n;}
function disasterStatus(message,error=false){const node=$w('dsStatus');node.textContent=message;node.className=error?'invoice-action-error':'invoice-action-info';}
function disasterSetBusy(busy){disasterBusy=busy;$w('dsMode').disabled=busy;$w('dsEntry').disabled=busy;$w('dsNew').disabled=busy;$w('tabDisaster').querySelectorAll('.ds-ship, #dsLedger button, #dsLedger input').forEach(e=>e.disabled=busy);}
function disasterNew(){disasterEditingId=null;disasterEditingState=null;disasterCart=[];disasterToken=disasterId();$w('dsBoxes').value='0';$w('dsLoose').value='1';$w('dsProduct').value='';$w('dsPack').value='1';$w('dsUnitPrice').value='0';$w('dsBoxPrice').value='0';$w('dsParty').value='';$w('dsReference').value='';$w('dsExpected').value='';$w('dsNote').value='';disasterModeUi();renderDisasterCart();dsBulkReset();disasterStatus('新しい入力を開始しました。');}
function disasterSaleBoxPrice(unitPrice,pack) {
  if(String(unitPrice??"").trim()===""||String(pack??"").trim()==="")return "";
  const u=Number(unitPrice),p=Number(pack),amount=u*p;
  if(!Number.isFinite(u)||u<0||!Number.isSafeInteger(p)||p<1||!Number.isFinite(amount)||amount>Number.MAX_SAFE_INTEGER)return "";
  return String(Math.round((amount+Number.EPSILON)*100)/100);
}
function disasterAutoBoxPrice(){
  if(disasterMode!=="sale")return;
  $w('dsBoxPrice').value=disasterSaleBoxPrice($w('dsUnitPrice').value,$w('dsPack').value);
  $w('dsBoxPrice').dataset.autoBox=$w('dsBoxPrice').value;
}
function disasterProductChanged(){const p=allProducts.find(p=>p.id===$w('dsProduct').value);const pack=Number(p?.disasterPackSize||1);$w('dsPack').value=String(pack);$w('dsPack').dataset.autoPack=String(pack);$w('dsUnitPrice').value=disasterMode==='purchase'?(p?.purchasePrice??''):String(p?.price||0);$w('dsBoxPrice').value=disasterMode==='purchase'?(p?.disasterPurchaseBoxPrice??''):String(p?.disasterBoxPrice??Number(p?.price||0)*pack);$w('dsBaseUnit').textContent=p?.unit||'個';$w('dsBoxPrice').dataset.autoBox=$w('dsBoxPrice').value;}
function renderDisasterCart(){
  $w('dsCart').innerHTML=disasterCart.map((i,n)=>`<tr><td>${safe(i.code)}</td><td>${safe(i.productName)}</td><td>${i.boxQty}箱＋${i.looseQty}${safe(i.unit)}<br>1箱${i.packSize}${safe(i.unit)}</td><td>${i.qty}${safe(i.unit)}</td><td>¥${i.amount.toLocaleString()}</td><td><button type="button" class="btn-secondary-inline ds-qty" data-index="${n}">数量変更</button><button type="button" class="btn-secondary-inline ds-remove" data-index="${n}">削除</button></td></tr>`).join('');
  $w('dsCart').querySelectorAll('.ds-qty').forEach(b=>b.onclick=()=>editDisasterCartQuantity(Number(b.dataset.index)));
  $w('dsCart').querySelectorAll('.ds-remove').forEach(b=>b.onclick=()=>{const item=disasterCart[Number(b.dataset.index)];if(item&&!disasterBusy)dsBulkClearProduct(item.productId);});
}
function disasterAddLine(){
  if(disasterBusy||!applyDsBulk(true))return;
  try{const p=allProducts.find(p=>p.id===$w('dsProduct').value);if(!p||!disasterEligible(p))throw Error('防災用品を選択してください');if(disasterCart.some(i=>i.productId===p.id))throw Error('同じ商品は1行にまとめてください。明細を削除し、数量をまとめて追加してください');if(disasterCart.length>=100)throw Error('1件の明細は100商品までです');const quantities=disasterQuantity($w('dsBoxes').value,$w('dsLoose').value,$w('dsPack').value),unitPrice=disasterMoney($w('dsUnitPrice').value===''&&quantities.looseQty===0?0:$w('dsUnitPrice').value,'ばら単価'),boxPrice=disasterMoney($w('dsBoxPrice').value===''&&quantities.boxQty===0?0:$w('dsBoxPrice').value,'箱単価');
    disasterCart.push({productId:p.id,productName:p.name,code:String(p.code||''),unit:p.unit||'個',...quantities,unitPrice,boxPrice,amount:quantities.boxQty*boxPrice+quantities.looseQty*unitPrice,receivedQty:0,masterState:disasterMasterState(p)});renderDisasterCart();dsBulkLoadCart();disasterStatus('明細を追加しました。在庫はまだ変わりません。');
  }catch(e){disasterStatus(e.message,true);}
}
async function saveDisasterPack(){
  if(disasterBusy||!inventoryWritesAllowed())return;const id=$w('dsProduct').value;
  try{const p=allProducts.find(p=>p.id===id);if(!p)throw Error('用品を選択してください');const pack=disasterQ($w('dsPack').value,'入数'),price=disasterMoney($w('dsBoxPrice').value,'箱単価');if(pack<1)throw Error('入数は1以上です');disasterSetBusy(true);
    await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const ref=db.collection(COLLECTION).doc(id),doc=await tx.get(ref);if(!doc.exists||disasterMasterState(doc.data())!==disasterMasterState(p))throw Error('商品情報が変わりました。選び直してください');tx.update(ref,{disasterPackSize:pack,...(disasterMode==='purchase'?{disasterPurchaseBoxPrice:price}:{disasterBoxPrice:price})});});disasterStatus('入数・箱単価を商品に保存しました。現在庫・ばら単価は変更しません。');
  }catch(e){disasterStatus(e.message,true);}finally{disasterSetBusy(false);}
}
async function createDisasterOrder(input){
  if(!inventoryWritesAllowed())throw Error('登録できません');
  if(!['sale','purchase'].includes(input.mode)||!input.party.trim()||!input.items.length||input.items.length>100)throw Error('相手先と1～100件の明細を入力してください');
  if(input.mode==='sale'&&!disasterChannels.includes(input.channel))throw Error('区分を選択してください');
  if(input.expected&&!s1ValidDate(input.expected))throw Error('入荷予定日を確認してください');
  const ids=new Set();for(const i of input.items){if(ids.has(i.productId))throw Error('同じ商品が重複しています');ids.add(i.productId);const q=disasterQuantity(i.boxQty,i.looseQty,i.packSize);if(q.qty!==i.qty)throw Error('箱数と合計数量が一致しません');disasterMoney(i.unitPrice,'単価');disasterMoney(i.boxPrice,'箱単価');if(i.amount!==q.boxQty*i.boxPrice+q.looseQty*i.unitPrice)throw Error('金額が一致しません');}
  const ref=db.collection(DISASTER_MOVEMENTS).doc(input.editId||'ds-'+input.mode+'-'+input.token);
  await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const existing=await tx.get(ref);if(input.editId){if(!existing.exists||!disasterCanEdit(existing.data())||disasterOrderState(existing.data())!==input.editState||existing.data().kind!=='disaster-'+input.mode+'-v1')throw Error('注文・発注の状態が変わりました。再度開き直してください');}else if(existing.exists)throw Error('この入力は登録済みです。一覧を確認してください');const docs=await Promise.all(input.items.map(i=>tx.get(db.collection(COLLECTION).doc(i.productId))));
    docs.forEach((d,n)=>{if(!d.exists||!disasterEligible(d.data())||disasterMasterState(d.data())!==input.items[n].masterState)throw Error('商品情報が変更されています。明細を追加し直してください');});
    tx.set(ref,{...(input.editId?existing.data():{}),revision:input.editId?Number(existing.data().revision||0)+1:1,...(input.editId?{updatedAt:stamp(),updatedBy:currentStaffName}:{}),kind:'disaster-'+input.mode+'-v1',status:'ordered',party:input.party.trim(),channel:input.mode==='sale'?input.channel:'発注',reference:input.reference.trim(),expectedDate:input.expected,note:input.note.trim(),items:input.items.map(({masterState,...i})=>({...i,receivedQty:0})),amount:input.items.reduce((n,i)=>n+i.amount,0),staff:input.editId?existing.data().staff:currentStaffName,createdAt:input.editId?existing.data().createdAt:stamp()});
  });return ref.id;
}
async function saveDisasterOrder(){
  if(disasterBusy||!applyDsBulk(true))return;const input={mode:disasterMode,party:$w('dsParty').value,channel:$w('dsChannel').value,reference:$w('dsReference').value,expected:$w('dsExpected').value,note:$w('dsNote').value,items:structuredClone(disasterCart),token:disasterToken,editId:disasterEditingId,editState:disasterEditingState};
  disasterSetBusy(true);try{await createDisasterOrder(input);disasterNew();disasterStatus(input.editId?'変更を保存しました。在庫数は変わりません。':input.mode==='sale'?'注文を登録しました。出荷確定時に在庫を減らします。':'発注を登録しました。入荷予定数に加え、入荷確定時に在庫を増やします。');}catch(e){disasterStatus((e.message||'保存できませんでした')+'。再実行前に一覧を確認してください。',true);}finally{disasterSetBusy(false);}
}
function disasterItemsSignature(items){return JSON.stringify(items.map(i=>[i.productId,i.qty,i.receivedQty||0,i.unitPrice,i.boxPrice,i.amount]));}
async function shipDisasterOrder(id,expectedSignature){
  if(!inventoryWritesAllowed())throw Error('出荷できません');const ref=db.collection(DISASTER_MOVEMENTS).doc(id);
  await db.runTransaction(async tx=>{const operation=await requireNoActiveReset(tx);const doc=await tx.get(ref);if(!doc.exists||doc.data().kind!=='disaster-sale-v1'||doc.data().status!=='ordered')throw Error('既に出荷済み・取消済みです');const order=doc.data();if(disasterItemsSignature(order.items)!==expectedSignature)throw Error('注文内容が変わりました');const seen=new Set();order.items.forEach(i=>{if(seen.has(i.productId))throw Error('商品明細が重複しています');seen.add(i.productId);if(!disasterQ(i.qty,'出荷数'))throw Error('数量が不正です');});
    const docs=await Promise.all(order.items.map(i=>tx.get(db.collection(COLLECTION).doc(i.productId))));docs.forEach((d,n)=>{if(d.exists){requireShippingActive(d.data(),operation);if(shippingPaperBox(d.data()))throw Error("紙製御み霊箱は出荷伝票でJAN検品してください");}if(!d.exists||inventoryStockQuantity(d.data().currentStock||0,'現在庫')-disasterQ(d.data().reservedStock||0,'準備確保数')<order.items[n].qty)throw Error('出荷可能数が不足：'+order.items[n].productName);});
    order.items.forEach((i,n)=>{tx.update(docs[n].ref,{currentStock:Number(docs[n].data().currentStock||0)-i.qty,...inventoryStockAudit(docs[n].data().currentStock??0,Number(docs[n].data().currentStock||0)-i.qty)});tx.set(db.collection(MOVEMENTS_COLLECTION).doc('ds-out-'+id+'-'+n),{productId:i.productId,productName:i.productName,unit:i.unit,type:'out',qty:i.qty,note:'防災斡旋 '+order.channel+' '+order.party,sourceDisasterOrder:id,staff:currentStaffName,createdAt:stamp()});});tx.update(ref,{status:'shipped',shippedAt:stamp(),shippedBy:currentStaffName});
  });
}
async function receiveDisasterOrder(id,index,qty,expectedReceived){
  if(!inventoryWritesAllowed())throw Error('入荷できません');qty=disasterQ(qty,'入荷数');if(qty<1)throw Error('1以上で入力してください');const ref=db.collection(DISASTER_MOVEMENTS).doc(id);
  await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const doc=await tx.get(ref);if(!doc.exists||doc.data().kind!=='disaster-purchase-v1'||!['ordered','part_received'].includes(doc.data().status))throw Error('入荷済み・取消済みです');const order=doc.data(),items=order.items.map(i=>({...i})),item=items[index];if(!item||Number(item.receivedQty||0)!==expectedReceived)throw Error('入荷状況が変わりました。再確認してください');if(qty>item.qty-expectedReceived)throw Error('未入荷数を超えています');const productRef=db.collection(COLLECTION).doc(item.productId),product=await tx.get(productRef);if(!product.exists)throw Error('商品がありません');const stock=inventoryStockQuantity(product.data().currentStock||0,'現在庫')+qty;if(!Number.isSafeInteger(stock))throw Error('数量が大きすぎます');item.receivedQty=expectedReceived+qty;
    tx.update(productRef,{currentStock:stock,...inventoryStockAudit(product.data().currentStock??0,stock)});tx.set(db.collection(MOVEMENTS_COLLECTION).doc('ds-in-'+id+'-'+index+'-'+item.receivedQty),{productId:item.productId,productName:item.productName,unit:item.unit,type:'in',qty,note:'防災用品入荷 '+order.party,sourceDisasterOrder:id,staff:currentStaffName,createdAt:stamp()});tx.update(ref,{items,status:items.every(i=>i.receivedQty===i.qty)?'received':'part_received',lastReceivedAt:stamp(),lastReceivedBy:currentStaffName});
  });
}
async function cancelDisasterOrder(id){if(!inventoryWritesAllowed())throw Error('取消できません');const ref=db.collection(DISASTER_MOVEMENTS).doc(id);await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const d=await tx.get(ref);if(!d.exists||!['disaster-sale-v1','disaster-purchase-v1'].includes(d.data().kind)||!['ordered','part_received'].includes(d.data().status))throw Error('取消できない状態です');tx.update(ref,{status:'cancelled',cancelledAt:stamp(),cancelledBy:currentStaffName});});}
async function disasterAction(action){if(disasterBusy)return;disasterSetBusy(true);try{await action();disasterStatus('反映しました。通常の在庫一覧にも反映されます。');}catch(e){disasterStatus(e.message||'処理できませんでした',true);}finally{disasterSetBusy(false);renderDisaster();}}
function disasterStockSummary(products,records){return products.map(p=>{const sales=records.filter(r=>r.kind==='disaster-sale-v1'&&r.status==='ordered').flatMap(r=>r.items).filter(i=>i.productId===p.id).reduce((n,i)=>n+i.qty,0),incoming=records.filter(r=>r.kind==='disaster-purchase-v1'&&['ordered','part_received'].includes(r.status)).flatMap(r=>r.items).filter(i=>i.productId===p.id).reduce((n,i)=>n+i.qty-Number(i.receivedQty||0),0),stock=Number(p.currentStock||0),reserved=Number(p.reservedStock||0),available=Math.max(0,stock-reserved);return {...p,stock,reserved,available,sales,incoming,required:reserved+sales,balance:stock-reserved-sales,afterBalance:stock+incoming-reserved-sales,shortage:Math.max(0,reserved+sales-stock),afterIncoming:Math.max(0,reserved+sales-stock-incoming)};});}
function renderDisasterShipQueue(records){
  const box=$w('dsShipQueue'),rows=records.filter(r=>r.kind==='disaster-sale-v1'&&r.status==='ordered');
  box.hidden=disasterMode!=='sale';
  $w('dsShipQueueCount').textContent=`未出荷 ${rows.length}件（下の検索・区分条件を反映）`;
  $w('dsShipQueueRows').innerHTML=rows.map(r=>`<article class="ds-ship-card"><div><strong>${safe(r.party)}</strong><span>${safe(r.channel)} ／ ${safe(r.reference||r.id)}</span><details><summary>${r.items.length}明細・¥${Number(r.amount||0).toLocaleString()} ／ 内容を確認</summary><ul>${r.items.map(i=>`<li>${safe(i.code)} ${safe(i.productName)}：${i.qty}${safe(i.unit||'個')}</li>`).join('')}</ul></details></div><button type="button" class="btn-primary ds-ship" data-id="${safe(r.id)}" ${disasterBusy?'disabled':''}>出荷確定・在庫反映</button></article>`).join('')||'<p>未出荷の注文はありません。</p>';
}
function renderDisaster(){
  if(!$w('dsProduct'))return;refreshDsBulk();const products=allProducts.filter(disasterEligible),selected=$w('dsProduct').value;$w('dsProduct').innerHTML='<option value="">商品を選択</option>'+products.map(p=>`<option value="${safe(p.id)}">${safe(p.code||'')} ${safe(p.name)}</option>`).join('');$w('dsProduct').value=selected;const selectedProduct=products.find(p=>p.id===selected),packInput=$w('dsPack');if(selectedProduct&&packInput.value===packInput.dataset.autoPack){packInput.value=String(selectedProduct.disasterPackSize||1);packInput.dataset.autoPack=packInput.value;const boxInput=$w('dsBoxPrice');if(boxInput.value===boxInput.dataset.autoBox){boxInput.value=disasterMode==='purchase'?(selectedProduct.disasterPurchaseBoxPrice??''):String(selectedProduct.disasterBoxPrice??Number(selectedProduct.price||0)*Number(packInput.value));boxInput.dataset.autoBox=boxInput.value;}}
  const term=$w('dsSearch').value.normalize('NFKC').trim().toLowerCase(),filter=$w('dsChannelFilter').value;
  const records=disasterRecords.filter(r=>r.kind===`disaster-${disasterMode}-v1`&&(!filter||disasterMode==='purchase'||r.channel===filter)&&(!term||[r.party,r.reference,r.note,...r.items.map(i=>i.productName+' '+i.code)].some(v=>String(v||'').normalize('NFKC').toLowerCase().includes(term))));
  renderDisasterShipQueue(records);
  $w('dsLedger').innerHTML=records.map(r=>{const purchase=disasterMode==='purchase',open=['ordered','part_received'].includes(r.status),status=({ordered:purchase?'未入荷':'未出荷',part_received:'一部入荷',received:'入荷済み',shipped:'出荷済み',cancelled:'取消済み'})[r.status]||r.status;return `<tr><td>${safe(dateLabel(r.createdAt))}<br>${safe(r.reference||r.id)}</td><td>${safe(r.channel)}<br>${safe(r.party)}</td><td>${r.items.map((i,n)=>`${safe(i.code)} ${safe(i.productName)}<br>${i.boxQty}箱＋${i.looseQty}${safe(i.unit)}＝${i.qty}${safe(i.unit)}${purchase?`（入荷済${i.receivedQty||0}）`:''}${purchase&&open&&i.receivedQty<i.qty?`<div class="ds-receive-row"><input type="number" min="1" max="${i.qty-i.receivedQty}" step="1" value="${i.qty-i.receivedQty}" aria-label="${safe(i.productName)}の今回入荷数量" data-receive="${safe(r.id)}:${n}"><button type="button" class="btn-secondary-inline ds-receive" data-id="${safe(r.id)}" data-index="${n}">入荷確定</button></div>`:''}`).join('<hr>')}</td><td>¥${Number(r.amount||0).toLocaleString()}<br>${purchase?'予定日 '+safe(r.expectedDate||'未定'):''}</td><td>${safe(status)}<br>${safe(r.note||'')}</td><td>${disasterCanEdit(r)?`<button type="button" class="btn-secondary-inline ds-edit" data-id="${safe(r.id)}">変更</button>`:""}${!purchase&&open?`<button type="button" class="btn-primary ds-ship" data-id="${safe(r.id)}">出荷確定</button>`:''}${open?`<button type="button" class="btn-secondary-inline ds-cancel" data-id="${safe(r.id)}">${purchase?'未入荷分を取消':'注文取消'}</button>`:''}</td></tr>`;}).join('')||'<tr><td colspan="6">まだ登録されていません</td></tr>';
  $w('dsLedger').querySelectorAll('.ds-edit').forEach(b=>b.onclick=()=>editDisasterOrder(b.dataset.id));
  $w('tabDisaster').querySelectorAll('.ds-ship').forEach(b=>b.onclick=()=>{const r=disasterRecords.find(r=>r.id===b.dataset.id);if(confirm('出荷を確定し通常在庫から減算しますか？'))disasterAction(()=>shipDisasterOrder(r.id,disasterItemsSignature(r.items)));});
  $w('dsLedger').querySelectorAll('.ds-receive').forEach(b=>b.onclick=()=>{const r=disasterRecords.find(r=>r.id===b.dataset.id),index=Number(b.dataset.index),input=b.parentElement.querySelector('input'),qty=input.value,expected=Number(r.items[index].receivedQty||0);if(confirm('今回の入荷数量を通常在庫へ加算しますか？'))disasterAction(()=>receiveDisasterOrder(r.id,index,qty,expected));});
  $w('dsLedger').querySelectorAll('.ds-cancel').forEach(b=>b.onclick=()=>{if(confirm('未処理分を取り消しますか？ 入荷済みの現在庫は変わりません。'))disasterAction(()=>cancelDisasterOrder(b.dataset.id));});
  $w('dsStock').innerHTML=disasterStockSummary(products,disasterRecords).map(p=>`<tr><td>${safe(p.code)}</td><td>${safe(p.name)}</td><td>${p.stock}${safe(p.unit)}</td><td>${p.reserved}</td><td>${p.available}</td><td>${p.sales}</td><td>${p.required}</td><td>${p.incoming}</td><td>${p.balance>0?"+":""}${p.balance}</td><td>${p.shortage}</td><td>${p.afterBalance>0?"+":""}${p.afterBalance}</td></tr>`).join('')||'<tr><td colspan="11">在庫一覧でカテゴリー「防災用品」の商品を登録してください</td></tr>';
  if(disasterBusy)$w('tabDisaster').querySelectorAll('.ds-ship, #dsLedger button, #dsLedger input').forEach(e=>e.disabled=true);
  $w('dsSummary').innerHTML=disasterChannels.map(c=>{const rows=disasterRecords.filter(r=>r.kind==='disaster-sale-v1'&&r.channel===c&&r.status!=='cancelled');return `<tr><td>${safe(c)}</td><td>${rows.length}</td><td>${rows.filter(r=>r.status==='ordered').length}</td><td>${rows.filter(r=>r.status==='shipped').length}</td><td>¥${rows.reduce((n,r)=>n+Number(r.amount||0),0).toLocaleString()}</td></tr>`;}).join('');
}
function subscribeDisaster(){
  incomingSources.disaster="loading";
  if(disasterUnsubscribe)disasterUnsubscribe();disasterRecords=[];renderDisaster();
  disasterUnsubscribe=db.collection(DISASTER_MOVEMENTS).onSnapshot(snapshot=>{disasterRecords=snapshot.docs.map(d=>({id:d.id,...d.data()})).filter(d=>['disaster-sale-v1','disaster-purchase-v1'].includes(d.kind)).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));renderDisaster();phoneRefreshAvailability();incomingSources.disaster="ready";refreshIncomingViews();},e=>{incomingSources.disaster="error";refreshIncomingViews();console.error(e);disasterStatus('防災斡旋データを取得できません。通信状態・権限を確認してください。',true);});
}
function disasterCsv(){const rows=[['商品コード','商品名','現在庫','月始祭等確保数','利用可能数','未出荷注文数','必要数','入荷予定数','過不足','不足数','入荷予定反映後過不足'],...disasterStockSummary(allProducts.filter(disasterEligible),disasterRecords).map(p=>[p.code,p.name,p.stock,p.reserved,p.available,p.sales,p.required,p.incoming,p.balance,p.shortage,p.afterBalance])];const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(v=>csvCell(typeof v==="string"&&/^[=+@\-\t\r]/.test(String(v??''))?"'"+String(v??''):String(v??''))).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='防災用品_在庫集計.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function initDisasterOps(){
  initDsBulkTools();
  for(const id of ['dsUnitPrice','dsPack'])$w(id).addEventListener('input',disasterAutoBoxPrice);
  $w('dsProduct').onchange=disasterProductChanged;$w('dsAddLine').onclick=disasterAddLine;$w('dsPackSave').onclick=saveDisasterPack;$w('dsSave').onclick=saveDisasterOrder;$w('dsNew').onclick=disasterNew;$w('dsCsv').onclick=disasterCsv;$w('dsSearch').oninput=$w('dsChannelFilter').onchange=renderDisaster;
  $w('dsMode').onchange=()=>{if(disasterCart.length||disasterEditingId||dsBulkHasDrafts()){$w('dsMode').value=disasterMode;return disasterStatus('明細を保存するか「新しい入力」で消してから切り替えてください。',true);}disasterMode=$w('dsMode').value;$w('dsPartyLabel').textContent=disasterMode==='sale'?'注文者・出荷先':'仕入先';$w('dsSave').textContent=disasterMode==='sale'?'注文を登録':'発注を登録';$w('dsExpectedWrap').hidden=disasterMode!=='purchase';$w('dsChannelWrap').hidden=disasterMode==='purchase';disasterToken=disasterId();$w('dsUnitPriceLabel').textContent=disasterMode==='purchase'?'仕入ばら単価（円・手入力）':'販売ばら単価（円）';$w('dsBoxPriceLabel').textContent=disasterMode==='purchase'?'仕入箱単価（円・手入力）':'販売箱単価（円）';disasterProductChanged();dsBulkReset();renderDisaster();};
  $w('dsFestival').onclick=()=>{switchTab('festival');$w('festivalMonth').focus();};
  auth.onAuthStateChanged(user=>{clearFestivalExcel();if(!user){if(disasterUnsubscribe)disasterUnsubscribe();disasterUnsubscribe=null;disasterRecords=[];disasterNew();renderDisaster();}});disasterNew();
  $w('festivalExcelPreviewBtn').onclick=previewFestivalExcel;$w('festivalExcelApplyBtn').onclick=applyFestivalExcel;
  for(const id of ['festivalExcelFile','festivalMonth'])$w(id).addEventListener('change',clearFestivalExcel);
}

function clearFestivalExcel(){festivalExcelGeneration++;festivalExcelPlan=null;$w('festivalExcelApplyBtn').disabled=true;$w('festivalExcelPreview').textContent='';}
function festivalDraftState(record){return festivalState(record);}
function parseFestivalExcel(book){
  const sheet=book.Sheets['頒布詳細'];if(!sheet)throw Error('「頒布詳細」シートがありません');
  const value=(col,row)=>sheet[col+row]?.v;
  if(!/商品.*コ.*ド|商品.*ｺ.*ﾄﾞ/.test(String(value('A',1)))||String(value('C',1)).normalize('NFKC').replace(/\s/g,'')!=='S1出')throw Error('A列「商品コード」・C列「S1出」の配置を確認してください');
  const range=XLSX.utils.decode_range(sheet['!ref']||'A1:A1');if(range.e.r>10000)throw Error('行数が多すぎます');const rows=[];
  for(let r=2;r<=range.e.r+1;r++){
    const raw=value('C',r),code=disasterCode(value('A',r)),name=String(value('B',r)??'').trim();
    if(raw===undefined||raw===null||raw===''){if(sheet['C'+r]?.f)throw Error(r+'行目のS1出の数式結果がありません。Excelで再計算して保存してください');continue;}
    if(['S1出','列3'].includes(String(raw).normalize('NFKC').replace(/\s/g,''))||/商品.*(?:コード|コート|コ.ド)/.test(code)||code==='列1')continue;
    if(!code)continue;
    if(sheet['C'+r]?.t==='e')throw Error(r+'行目のS1出がエラーです');
    const qty=disasterQ(raw,r+'行目のS1出');if(!qty)continue;
    rows.push({row:r,code,name,qty});
  }
  if(!rows.length)throw Error('C列「S1出」に1以上の準備数量を入力してください');return rows;
}
async function prepareFestivalExcel(book,month,source){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('対象月を選択してください');
  const rows=parseFestivalExcel(book),snapshot=await db.collection(COLLECTION).get({source:'server'}),products=snapshot.docs.map(d=>({id:d.id,...d.data()})),doc=await db.collection(FESTIVALS).doc(month).get({source:'server'}),prior=doc.exists?doc.data():null;
  if(prior&&prior.status!=='draft')throw Error('準備確定済み・精算済みの月へは取り込めません');
  if((prior?.excelImports||[]).includes(source.digest))throw Error('このExcelは同じ月へ取込済みです');
  const errors=[],warnings=[],states={},mapped=new Map();
  for(const row of rows){const codeMatches=products.filter(p=>disasterCode(p.code)===row.code);const matches=codeMatches.length>1?codeMatches.filter(p=>s1Name(p.name)===s1Name(row.name)):codeMatches;if(matches.length!==1){errors.push(row.row+'行：'+row.code+' '+row.name+'（'+(matches.length?'コード重複':'未登録')+'）');continue;}const p=matches[0];if(mapped.has(p.id)){errors.push(row.row+'行：同じ商品コードが複数行にあります：'+row.code);continue;}if(disasterCode(row.name).replace(/\s/g,'')!==disasterCode(p.name).replace(/\s/g,''))warnings.push(row.code+'：Excel名「'+row.name+'」→登録名「'+p.name+'」');states[p.id]=disasterMasterState(p);mapped.set(p.id,{productId:p.id,name:p.name,code:String(p.code||''),category:categoryLabel(p.category),unit:p.unit||'個',price:Number(p.price||0),qty:row.qty,completedQty:0,directQty:0,returnedQty:0,ngQty:0});}
  if(errors.length)throw Error('一致しない商品があります。商品一覧を修正してから再度確認してください。\n'+errors.slice(0,60).join('\n')+(errors.length>60?'\nほか'+(errors.length-60)+'行':''));
  const merged=new Map((prior?.items||[]).map(i=>[i.productId,{...i}]));
  for(const [id,item]of mapped){const old=merged.get(id);merged.set(id,{...item,...old,qty:item.qty,name:item.name,code:item.code,category:item.category,unit:item.unit});}
  const items=[...merged.values()].map(i=>festivalViewItem(i,prior));if(items.length>245)throw Error('現在の準備確定は245商品までです。既存の準備案と合わせた件数を確認してください');
  return {month,items,states,priorItems:(prior?.items||[]).map(i=>festivalViewItem(i,prior)),priorState:festivalDraftState(prior),source,warnings,count:mapped.size,quantity:[...mapped.values()].reduce((n,i)=>n+i.qty,0)};
}
async function commitFestivalExcel(plan){
  if(!inventoryWritesAllowed())throw Error('登録できません');const ref=db.collection(FESTIVALS).doc(plan.month);
  await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const doc=await tx.get(ref),old=doc.exists?doc.data():null;if(festivalDraftState(old)!==plan.priorState)throw Error('準備案が変更されています。もう一度取込内容を確認してください');if(old&&old.status!=='draft')throw Error('準備確定済みです');
    for(const [id,state] of Object.entries(plan.states)){const p=await tx.get(db.collection(COLLECTION).doc(id));if(!p.exists||disasterMasterState(p.data())!==state)throw Error('商品情報が変わりました。再確認してください');}
    tx.set(ref,{...(old||{}),month:plan.month,status:'draft',stockMode:FESTIVAL_COMPLETED_MODE,festivalVersion:2,preparationMode:FESTIVAL_ITEM_MODE,revision:Number(old?.revision||0)+1,...(festivalLegacySnapshot(old)?{legacySnapshot:festivalLegacySnapshot(old)}:{}),items:plan.items,excelImports:[...(old?.excelImports||[]),plan.source.digest],lastExcelSource:plan.source,updatedBy:currentStaffName,updatedAt:stamp()});
  });
}
function festivalExcelSetBusy(busy){festivalExcelBusy=busy;for(const id of ['festivalExcelFile','festivalExcelPreviewBtn','festivalMonth'])$w(id).disabled=busy;$w('festivalExcelApplyBtn').disabled=busy||!festivalExcelPlan;}
function festivalUiSignature(items){return JSON.stringify(items.map(i=>[i.productId,...['qty',...festivalFields,'pendingQty','price'].map(k=>Number(i[k]||0))]).sort((a,b)=>a[0].localeCompare(b[0])));}
async function previewFestivalExcel(){
  if(festivalExcelBusy)return;clearFestivalExcel();const generation=festivalExcelGeneration,file=$w('festivalExcelFile').files[0],month=festivalKey();
  if(!file)return $w('festivalExcelPreview').textContent='Excelを選択してください';if(file.size>20*1024*1024)return $w('festivalExcelPreview').textContent='20MB以下のExcelを選択してください';
  festivalExcelSetBusy(true);
  try{const bytes=await file.arrayBuffer(),digest=await s1Digest(Array.from(new Uint8Array(bytes)).join(',')),book=XLSX.read(bytes,{type:'array'});const plan=await prepareFestivalExcel(book,month,{fileName:file.name,digest,sheet:'頒布詳細',column:'C（S1出）'});if(generation!==festivalExcelGeneration||festivalKey()!==month)return;const uiSignature=festivalUiSignature(collectFestival());if(uiSignature!==festivalUiSignature(plan.priorItems))throw Error('月始祭表の未保存の入力があります。対象月を開き直すか、先に「入力を保存」してください');plan.uiSignature=uiSignature;festivalExcelPlan=plan;
    $w('festivalExcelPreview').textContent=`対象月：${month}\n取込：${plan.count}商品・${plan.quantity}（各商品の基準単位）\nC列「S1出」のみを予定数へ反映します。実際準備完了数には転記しません。\n同じ商品の予定数を置換し、新方式で入力済みの準備完了数・良品戻り等は保持します。現在庫は変わりません。\n\n`+plan.items.map(i=>`${i.code} ${i.name}：${i.qty}${i.unit}`).join('\n')+(plan.warnings.length?'\n\n商品名の確認：\n'+plan.warnings.join('\n'):'');
  }catch(e){$w('festivalExcelPreview').textContent=e.message||'読込できませんでした';}finally{festivalExcelSetBusy(false);}
}
async function applyFestivalExcel(){
  if(festivalExcelBusy||!festivalExcelPlan)return;const plan=festivalExcelPlan;if(festivalKey()!==plan.month)return clearFestivalExcel();if(festivalUiSignature(collectFestival())!==plan.uiSignature){clearFestivalExcel();$w('festivalExcelPreview').textContent='準備表の入力が変わりました。先に入力を保存し、取込内容を確認し直してください。';return;}if(!confirm(plan.month+'の準備案へ取り込みます。同じ商品の準備数を置き換えます。よろしいですか？'))return;
  festivalExcelSetBusy(true);try{await commitFestivalExcel(plan);clearFestivalExcel();await loadFestival();$w('festivalExcelPreview').textContent='予定数に取り込みました。在庫は変わりません。各行の「今回準備数」を入力し「この数量を準備完了」で登録してください。';}catch(e){clearFestivalExcel();$w('festivalExcelPreview').textContent=(e.message||'保存できませんでした')+'。保存済みか確認してから再度読み込んでください。';}finally{festivalExcelSetBusy(false);}
}

let disasterEditingId=null,disasterEditingState=null;
function disasterOrderState(order){return JSON.stringify([order.kind,order.status,order.party,order.channel,order.reference||'',order.expectedDate||'',order.note||'',order.items,order.amount,Number(order.revision||0)]);}
function disasterCanEdit(order){return ['disaster-sale-v1','disaster-purchase-v1'].includes(order.kind)&&order.status==='ordered'&&order.items.every(i=>Number(i.receivedQty||0)===0);}
function disasterModeUi(){
  dsBulkUpdateLabels();
  $w('dsMode').value=disasterMode;$w('dsPartyLabel').textContent=disasterMode==='sale'?'注文者・出荷先':'仕入先';$w('dsSave').textContent=disasterEditingId?'変更を保存':disasterMode==='sale'?'注文を登録':'発注を登録';$w('dsExpectedWrap').hidden=disasterMode!=='purchase';$w('dsChannelWrap').hidden=disasterMode==='purchase';$w('dsUnitPriceLabel').textContent=disasterMode==='purchase'?'仕入ばら単価（円・手入力）':'販売ばら単価（円）';$w('dsBoxPriceLabel').textContent=disasterMode==='purchase'?'仕入箱単価（円・手入力）':'販売箱単価（円）';
}
function editDisasterOrder(id){
  if(disasterBusy)return;const order=disasterRecords.find(o=>o.id===id);if(!order||!disasterCanEdit(order))return disasterStatus('出荷済み・入荷処理済み・取消済みの明細は変更できません。',true);
  if((disasterCart.length||dsBulkHasDrafts())&&!confirm('入力中の明細を閉じて、この登録内容を変更しますか？'))return;
  try{const items=order.items.map(i=>{const p=allProducts.find(p=>p.id===i.productId);if(!p)throw Error('削除された商品があります。商品一覧を確認してください');return {...i,masterState:disasterMasterState(p)};});
    disasterEditingId=id;disasterEditingState=disasterOrderState(order);disasterMode=order.kind==='disaster-sale-v1'?'sale':'purchase';disasterCart=items;dsBulkLoadCart();
    $w('dsParty').value=order.party;$w('dsReference').value=order.reference||'';$w('dsChannel').value=order.channel;$w('dsExpected').value=order.expectedDate||'';$w('dsNote').value=order.note||'';disasterModeUi();renderDisasterCart();renderDisaster();disasterStatus('登録済み内容を変更中です。上の一括入力表で数量・単価を修正し、最後に「変更を保存」を押してください。商品を外す場合はその行の「入力をクリア」を押してください。');$w('dsEntry').scrollIntoView?.({block:'start',behavior:'smooth'});
  }catch(e){disasterStatus(e.message,true);}
}
function editDisasterCartQuantity(index){
  const item=disasterCart[index];if(item&&!disasterBusy)focusDsBulkProduct(item.productId);
}

// 電話受注は受付記録のみ。在庫・引当・出荷伝票を変更しない。
const PHONE_KIND='phone-reception-v1';
const phoneFieldIds={customerType:'phoneCustomerType',customerCode:'phoneCustomerCode',customerName:'phoneCustomerName',contactName:'phoneContactName',tel:'phoneTel',postalCode:'phonePostal',address:'phoneAddress',shipName:'phoneShipName',shipAddress:'phoneShipAddress',deliveryDate:'phoneDeliveryDate',deliveryTime:'phoneDeliveryTime',paymentMemo:'phonePayment',memo:'phoneMemo'};
let phoneSubscriptionEpoch=0;
let phoneReceipts=[],phoneItems=[],phoneBusy=false,phoneUnsubscribe=null,phoneLoaded=false,phoneEditingId='',phoneRevision=0,phoneCreatedNumber='',phoneReviewState='',phoneLookupGeneration=0;
const pt=id=>document.getElementById(id);
function phoneText(v){return String(v??'').normalize('NFKC').trim();}
function phoneKey(v){return phoneText(v).replace(/\D/g,'');}
function phoneMessage(message,error=false){pt('phoneStatus').textContent=message;pt('phoneStatus').className=error?'invoice-action-error':'invoice-action-info';}
function phoneInvalidateReview(){phoneReviewState='';pt('phoneConfirmed').checked=false;pt('phoneReview').textContent='';}
function phoneSetBusy(busy){phoneBusy=busy;pt('phoneForm').disabled=busy;pt('phoneNewBtn').disabled=busy;pt('phoneLedger').querySelectorAll('button').forEach(b=>b.disabled=busy);}
function phoneClearEntry(){pt('phoneProduct').value='';pt('phoneProductSearch').value='';pt('phonePack').value='1';pt('phoneBoxes').value='0';pt('phoneLoose').value='1';pt('phoneUnitPrice').value='';pt('phoneBoxPrice').value='';pt('phoneItemAvailability').textContent='';}
function phoneNewRecord(){
  phoneEditingId='phone-'+crypto.randomUUID();phoneRevision=0;phoneCreatedNumber='';phoneItems=[];phoneLookupGeneration++;
  for(const id of Object.values(phoneFieldIds))pt(id).value='';pt('phoneCustomerType').value='dojo';pt('phonePayment').value='未確認';pt('phoneCandidates').replaceChildren();phoneClearEntry();phoneInvalidateReview();phoneRenderItems();phoneRenderProducts();phoneMessage('新しい電話受付です。電話の途中でも「一時保存」できます。');
}
function phoneFields(){return Object.fromEntries(Object.entries(phoneFieldIds).map(([key,id])=>[key,phoneText(pt(id).value)]));}
function phonePendingEntry(){return {search:pt('phoneProductSearch').value,productId:pt('phoneProduct').value,pack:pt('phonePack').value,boxes:pt('phoneBoxes').value,loose:pt('phoneLoose').value,unitPrice:pt('phoneUnitPrice').value,boxPrice:pt('phoneBoxPrice').value};}
function phoneFormState(){return JSON.stringify({fields:phoneFields(),items:phoneItems,pending:phonePendingEntry()});}
function phoneStockInfo(productId,products=allProducts,slips=allSlips,disaster=disasterRecords){
  const p=products.find(p=>p.id===productId);if(!p)return null;
  const stock=Number(p.currentStock||0),reserved=Number(p.reservedStock||0);
  const out=slips.filter(s=>s.type==='out'&&s.status==='draft').flatMap(s=>s.items||[]).filter(i=>i.productId===productId).reduce((n,i)=>n+Number(i.plannedQty||0),0);
  const sales=disaster.filter(r=>r.kind==='disaster-sale-v1'&&r.status==='ordered').flatMap(r=>r.items||[]).filter(i=>i.productId===productId).reduce((n,i)=>n+Number(i.qty||0),0);
  return {stock,reserved,pending:out+sales,available:stock-reserved-out-sales,unit:p.unit||'個'};
}
function phoneRefreshAvailability(){
  const p=allProducts.find(p=>p.id===pt('phoneProduct').value),s=p?phoneStockInfo(p.id):null;
  pt('phoneItemAvailability').textContent=s?`現在庫 ${s.stock}${s.unit} ／ 月始祭等確保 ${s.reserved} ／ 他の未出荷 ${s.pending} ／ 差引見込 ${s.available}${s.unit}。電話受付分は引当・減算しません。`:'';
}
function phoneProductChanged(){const p=allProducts.find(p=>p.id===pt('phoneProduct').value);pt('phonePack').value=String(p?.disasterPackSize||1);pt('phoneUnitPrice').value=p?String(p.price??0):'';pt('phoneBoxPrice').value=p?String(p.disasterBoxPrice??Number(p.price||0)*Number(p.disasterPackSize||1)):'';phoneRefreshAvailability();phoneInvalidateReview();}
function phoneRenderProducts(){
  const node=pt('phoneProduct');if(!node)return;const selected=node.value,query=phoneText(pt('phoneProductSearch').value).toLowerCase();
  const matches=allProducts.filter(p=>!query||[p.code,p.name,p.barcode].some(v=>phoneText(v).toLowerCase().includes(query)));
  node.innerHTML='<option value="">商品を選択</option>'+matches.map(p=>`<option value="${safe(p.id)}">${safe(p.code||'')} ${safe(p.name)}</option>`).join('');
  node.value=matches.some(p=>p.id===selected)?selected:'';phoneRefreshAvailability();
}
function phoneSearchProduct(){
  phoneInvalidateReview();phoneRenderProducts();const term=phoneText(pt('phoneProductSearch').value).toUpperCase();
  const exact=allProducts.filter(p=>[p.code,p.barcode].some(v=>phoneText(v).toUpperCase()===term));
  if(term&&exact.length===1){pt('phoneProduct').value=exact[0].id;phoneProductChanged();}else if(!pt('phoneProduct').value){pt('phoneUnitPrice').value='';pt('phoneBoxPrice').value='';}
}
function phoneAddItem(){
  try{const p=allProducts.find(p=>p.id===pt('phoneProduct').value);if(!p)throw Error('商品を選択してください');if(phoneItems.length>=100)throw Error('1件100商品までです');if(phoneItems.some(i=>i.productId===p.id))throw Error('同じ商品は1行にまとめてください。「数量変更」で変更できます');const q=disasterQuantity(pt('phoneBoxes').value,pt('phoneLoose').value,pt('phonePack').value),unitPrice=disasterMoney(pt('phoneUnitPrice').value===''&&!q.looseQty?0:pt('phoneUnitPrice').value,'ばら単価'),boxPrice=disasterMoney(pt('phoneBoxPrice').value===''&&!q.boxQty?0:pt('phoneBoxPrice').value,'箱単価');
    phoneItems.push({productId:p.id,code:String(p.code||''),productName:p.name,unit:p.unit||'個',...q,unitPrice,boxPrice,amount:q.boxQty*boxPrice+q.looseQty*unitPrice});phoneClearEntry();phoneRenderProducts();phoneRenderItems();phoneInvalidateReview();phoneMessage('商品を追加しました。在庫は変わりません。');
  }catch(e){phoneMessage(e.message,true);}
}
function phoneRenderItems(){
  pt('phoneItems').innerHTML=phoneItems.map((i,n)=>`<tr><td>${safe(i.code)}</td><td>${safe(i.productName)}</td><td>${i.boxQty}箱＋${i.looseQty}${safe(i.unit)}<br>1箱${i.packSize}${safe(i.unit)}／合計${i.qty}${safe(i.unit)}</td><td>ばら ¥${i.unitPrice.toLocaleString()}<br>箱 ¥${i.boxPrice.toLocaleString()}</td><td>¥${i.amount.toLocaleString()}</td><td><button type="button" class="btn-secondary-inline phone-qty" data-index="${n}">数量変更</button><button type="button" class="btn-secondary-inline phone-remove" data-index="${n}">削除</button></td></tr>`).join('');
  pt('phoneItems').querySelectorAll('.phone-remove').forEach(b=>b.onclick=()=>{phoneItems.splice(Number(b.dataset.index),1);phoneRenderItems();phoneInvalidateReview();});
  pt('phoneItems').querySelectorAll('.phone-qty').forEach(b=>b.onclick=()=>{const i=phoneItems[Number(b.dataset.index)],boxes=prompt('箱数',String(i.boxQty));if(boxes===null)return;const loose=prompt('ばら数量（1箱'+i.packSize+i.unit+'）',String(i.looseQty));if(loose===null)return;try{Object.assign(i,disasterQuantity(boxes,loose,i.packSize));i.amount=i.boxQty*i.boxPrice+i.looseQty*i.unitPrice;phoneRenderItems();phoneInvalidateReview();}catch(e){phoneMessage(e.message,true);}});
  pt('phoneTotal').textContent='商品金額合計：¥'+phoneItems.reduce((n,i)=>n+i.amount,0).toLocaleString()+'（送料等は含みません）';
}
function validatePhoneReceipt(input,status){
  if(!['draft','received'].includes(status))throw Error('受付状態が不正です');const f=input.fields;
  if(!['dojo','individual'].includes(f.customerType))throw Error('お客様区分を選択してください');
  if(f.customerCode)normalizeDestinationCode(f.customerCode);
  if(f.deliveryDate&&!s1ValidDate(f.deliveryDate))throw Error('配達指定日を確認してください');
  if(Object.values(f).some(v=>typeof v!=='string'||v.length>2000))throw Error('入力が長すぎます。備考等は2000文字以内です');
  if(status==='received'&&(!f.customerName||phoneKey(f.tel).length<6||phoneKey(f.tel).length>15||!input.items.length))throw Error('お客様名・電話番号・商品明細を確認してください');
  if(status==='received'&&(input.pending.productId||phoneText(input.pending.search)))throw Error('選択中の商品を「明細を追加」するか、商品選択を空にしてください');
  if(status==='draft'&&!Object.entries(f).some(([key,value])=>key!=='customerType'&&(key!=='paymentMemo'||value!=='未確認')&&phoneText(value))&&!input.items.length&&!input.pending.productId&&!input.pending.search)throw Error('受付内容を何か入力してください');
  if(input.items.length>100)throw Error('明細は100商品までです');const ids=new Set();for(const i of input.items){if(ids.has(i.productId))throw Error('商品が重複しています');ids.add(i.productId);const q=disasterQuantity(i.boxQty,i.looseQty,i.packSize);if(q.qty!==i.qty)throw Error('合計数量が一致しません');disasterMoney(i.unitPrice,'ばら単価');disasterMoney(i.boxPrice,'箱単価');if(i.amount!==q.boxQty*i.boxPrice+q.looseQty*i.unitPrice)throw Error('商品金額が一致しません');}
  return {...f,customerCode:f.customerCode?normalizeDestinationCode(f.customerCode):''};
}
function phoneReviewText(fields,items){return `お客様：${fields.customerType==='dojo'?'道場':'個人'} ${fields.customerName}\nコード：${fields.customerCode||'なし'} ／ ご担当：${fields.contactName||'未記入'}\n電話：${fields.tel}\n住所：${fields.postalCode} ${fields.address}\nお届け先：${fields.shipName||fields.customerName}\nお届け先住所：${fields.shipAddress||fields.address||'未確認'}\n指定：${fields.deliveryDate||'指定なし'} ${fields.deliveryTime||''}\n支払方法メモ：${fields.paymentMemo}\n\n`+items.map(i=>`${i.code} ${i.productName}\n${i.boxQty}箱＋${i.looseQty}${i.unit}（1箱${i.packSize}${i.unit}）＝${i.qty}${i.unit}　¥${i.amount.toLocaleString()}`).join('\n')+`\n\n商品金額合計：¥${items.reduce((n,i)=>n+i.amount,0).toLocaleString()}（送料等は含みません）\n備考：${fields.memo||'なし'}`;}
function phoneReview(){try{const input={fields:phoneFields(),items:phoneItems,pending:phonePendingEntry()};validatePhoneReceipt(input,'received');phoneReviewState=phoneFormState();pt('phoneReview').textContent=phoneReviewText(input.fields,input.items);pt('phoneConfirmed').checked=false;phoneMessage('内容を復唱し、確認チェックを入れて「受付済みとして保存」を押してください。');}catch(e){phoneInvalidateReview();phoneMessage(e.message,true);}}
async function commitPhoneReceipt(input,status){
  if(!inventoryWritesAllowed())throw Error('現在は保存できません');const fields=validatePhoneReceipt(input,status),ref=db.collection(ORDERS_COLLECTION).doc(input.id);
  if(!/^phone-[a-zA-Z0-9-]{8,80}$/.test(input.id)||!Number.isSafeInteger(input.revision)||input.revision<0)throw Error('受付ID・更新回数を確認してください');
  let revision=0,number='';await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const prior=await tx.get(ref);if(input.revision===0&&prior.exists)throw Error('既に保存されています。一覧を確認してください');if(input.revision>0&&(!prior.exists||prior.data().kind!==PHONE_KIND||prior.data().status==='cancelled'||Number(prior.data().revision||0)!==input.revision))throw Error('別の操作で変更・取消されています。開き直してください');
    const stocks=[];for(const i of input.items){const p=await tx.get(db.collection(COLLECTION).doc(i.productId));if(status==='received'&&(!p.exists||String(p.data().code||'')!==i.code||(p.data().unit||'個')!==i.unit))throw Error('商品が削除・変更されています。明細を確認してください');stocks.push(p.exists?Number(p.data().currentStock||0):null);}
    revision=input.revision+1;number=prior.exists?prior.data().receiptNumber:'TEL-'+todayDateInputValue().replace(/-/g,'')+'-'+input.id.slice(-8).toUpperCase();
    tx.set(ref,{kind:PHONE_KIND,type:'phone-reception',receiptNumber:number,status,revision,...fields,phoneKey:phoneKey(fields.tel),items:input.items.map((i,n)=>({...i,stockAtReception:stocks[n]})),pending:input.pending,amount:input.items.reduce((n,i)=>n+i.amount,0),createdAt:prior.exists?prior.data().createdAt:stamp(),createdBy:prior.exists?prior.data().createdBy:currentStaffName,updatedAt:stamp(),updatedBy:currentStaffName});
  });return {revision,receiptNumber:number};
}
async function phoneSave(status){
  if(phoneBusy)return;if(status==='received'&&(!pt('phoneConfirmed').checked||phoneReviewState!==phoneFormState()))return phoneMessage('最新の内容で復唱確認を行い、確認チェックを入れてください。',true);
  const input={id:phoneEditingId,revision:phoneRevision,fields:phoneFields(),items:structuredClone(phoneItems),pending:phonePendingEntry()};phoneSetBusy(true);
  try{const result=await commitPhoneReceipt(input,status);if(phoneEditingId!==input.id)return;phoneRevision=result.revision;phoneCreatedNumber=result.receiptNumber;phoneInvalidateReview();phoneMessage(`${result.receiptNumber}：${status==='draft'?'一時保存':'受付済みとして保存'}しました。在庫・出荷伝票は変更していません。`);}catch(e){phoneMessage((e.message||'保存できませんでした')+'。再実行前に一覧を確認してください。',true);}finally{phoneSetBusy(false);}
}
function phoneOpen(id){
  if(phoneBusy)return;const r=phoneReceipts.find(r=>r.id===id);if(!r)return;
  if(!confirm('入力中の内容を閉じて、この受付記録を開きますか？'))return;
  if(r.status==='cancelled')return phoneMessage('取消済みです。詳細欄から受付内容を確認できます。');
  phoneLookupGeneration++;phoneEditingId=r.id;phoneRevision=Number(r.revision||0);phoneCreatedNumber=r.receiptNumber;phoneItems=r.items.map(({stockAtReception,...i})=>i);
  for(const [key,field]of Object.entries(phoneFieldIds))pt(field).value=r[key]||'';
  const pending=r.pending||{};pt('phoneProductSearch').value=pending.search||'';phoneRenderProducts();pt('phoneProduct').value=pending.productId||'';for(const [key,id]of [['pack','phonePack'],['boxes','phoneBoxes'],['loose','phoneLoose'],['unitPrice','phoneUnitPrice'],['boxPrice','phoneBoxPrice']])pt(id).value=pending[key]??(key==='pack'||key==='loose'?'1':key==='boxes'?'0':'');
  phoneRenderItems();phoneRefreshAvailability();phoneInvalidateReview();phoneMessage(r.receiptNumber+'を開きました。修正後に保存してください。');pt('phoneForm').scrollIntoView?.({block:'start',behavior:'smooth'});
}
async function cancelPhoneReceipt(id,expectedRevision){
  if(!inventoryWritesAllowed())throw Error('取消できません');const ref=db.collection(ORDERS_COLLECTION).doc(id);
  await db.runTransaction(async tx=>{await requireNoActiveReset(tx);const d=await tx.get(ref);if(!d.exists||d.data().kind!==PHONE_KIND||d.data().status==='cancelled'||Number(d.data().revision||0)!==expectedRevision)throw Error('受付状態が変わっています。一覧を確認してください');tx.update(ref,{status:'cancelled',revision:expectedRevision+1,cancelledAt:stamp(),cancelledBy:currentStaffName});});
}
function phoneRenderLedger(){
  if(!pt('phoneLedger'))return;const q=phoneText(pt('phoneSearch').value).toLowerCase(),filter=pt('phoneStatusFilter').value;
  const rows=phoneReceipts.filter(r=>(!filter||r.status===filter)&&(!q||[r.receiptNumber,r.customerName,r.customerCode,r.tel,r.contactName,...(r.items||[]).map(i=>i.productName+' '+i.code)].some(v=>phoneText(v).toLowerCase().includes(q))));
  pt('phoneLedger').innerHTML=rows.map(r=>`<tr><td>${safe(r.receiptNumber)}<br>${safe(dateLabel(r.updatedAt))}</td><td>${r.customerType==='dojo'?'道場':'個人'} ${safe(r.customerName||'未入力')}<br>${safe(r.customerCode||'')} ${safe(r.tel||'')}</td><td>${(r.items||[]).map(i=>`${safe(i.code)} ${safe(i.productName)}：${i.qty}${safe(i.unit)}`).join('<br>')||'明細未入力'}<br>¥${Number(r.amount||0).toLocaleString()}<details><summary>受付内容</summary><pre class="phone-recap">${safe(phoneReviewText(r,r.items||[]))}</pre></details></td><td>${safe(({draft:'一時保存',received:'受付済み',cancelled:'取消済み'})[r.status]||r.status)}<br>${safe(r.createdBy||'')}</td><td>${r.status!=='cancelled'?`<button type="button" class="btn-secondary-inline phone-open" data-id="${safe(r.id)}">開く・変更</button><button type="button" class="btn-secondary-inline phone-cancel" data-id="${safe(r.id)}">取消</button>`:''}</td></tr>`).join('')||'<tr><td colspan="5">受付記録はありません</td></tr>';
  pt('phoneLedger').querySelectorAll('.phone-open').forEach(b=>b.onclick=()=>phoneOpen(b.dataset.id));pt('phoneLedger').querySelectorAll('.phone-cancel').forEach(b=>b.onclick=async()=>{if(phoneBusy||!confirm('この受付を取り消しますか？ 履歴は残り、在庫は変わりません。'))return;const r=phoneReceipts.find(r=>r.id===b.dataset.id);phoneSetBusy(true);try{await cancelPhoneReceipt(r.id,Number(r.revision||0));if(phoneEditingId===r.id)phoneNewRecord();phoneMessage('受付を取り消しました。');}catch(e){phoneMessage(e.message,true);}finally{phoneSetBusy(false);}});if(phoneBusy)pt('phoneLedger').querySelectorAll('button').forEach(b=>b.disabled=true);
}
async function phoneFindCustomer(){
  if(phoneBusy)return;const generation=++phoneLookupGeneration,type=pt('phoneCustomerType').value,code=phoneText(pt('phoneCustomerCode').value),tel=phoneKey(pt('phoneTel').value);pt('phoneCandidates').replaceChildren();
  try{let master=null,snapshot;if(code){const normalized=normalizeDestinationCode(code);const doc=await db.collection(DESTINATIONS_COLLECTION).doc(normalized).get({source:'server'});if(doc.exists&&type==='dojo')master={customerType:'dojo',customerCode:normalized,customerName:doc.data().shipTo||doc.data().partner||'',tel:doc.data().partnerTel||'',address:doc.data().partnerAddress||''};snapshot=await db.collection(ORDERS_COLLECTION).where('kind','==',PHONE_KIND).where('customerCode','==',normalized).get({source:'server'});}else{if(tel.length<6||tel.length>15)throw Error('お客様コード、または電話番号を入力してください');snapshot=await db.collection(ORDERS_COLLECTION).where('kind','==',PHONE_KIND).where('phoneKey','==',tel).get({source:'server'});}
    if(generation!==phoneLookupGeneration)return;const prior=snapshot.docs.map(d=>d.data()).filter(r=>r.customerType===type&&r.status!=='cancelled').sort((a,b)=>(b.updatedAt?.seconds||0)-(a.updatedAt?.seconds||0)||(b.updatedAt?.nanoseconds||0)-(a.updatedAt?.nanoseconds||0)),unique=new Map();for(const r of [master,...prior].filter(Boolean)){const key=JSON.stringify([r.customerType,r.customerCode,r.customerName,r.contactName,r.tel,r.postalCode,r.address,r.shipName,r.shipAddress]);if(!unique.has(key))unique.set(key,r);}
    if(!unique.size)return phoneMessage('一致する登録・受付履歴がありません。初回は手入力してください。');
    for(const r of [...unique.values()].slice(0,20)){const b=document.createElement('button');b.type='button';b.className='btn-secondary-inline';b.textContent=`${r.customerCode||'コードなし'} ${r.customerName||'名称未入力'} ／ ${r.tel||'電話未入力'} ／ ${r.address||'住所未入力'} を使う`;b.onclick=()=>{for(const key of ['customerType','customerCode','customerName','contactName','tel','postalCode','address','shipName','shipAddress'])pt(phoneFieldIds[key]).value=r[key]||'';phoneLookupGeneration++;pt('phoneCandidates').replaceChildren();phoneInvalidateReview();phoneMessage('選んだお客様情報を表示しました。今回のお届け先を確認してください。');};pt('phoneCandidates').appendChild(b);}phoneMessage('候補を選択してください。注文内容・配達指定は引き継ぎません。');
  }catch(e){if(generation===phoneLookupGeneration)phoneMessage(e.message||'検索できませんでした。通信状態を確認してください。',true);}
}
function subscribePhoneReceipts(){
  if(phoneUnsubscribe)phoneUnsubscribe();const epoch=++phoneSubscriptionEpoch;phoneReceipts=[];phoneLoaded=false;phoneRenderLedger();phoneUnsubscribe=db.collection(ORDERS_COLLECTION).where('kind','==',PHONE_KIND).onSnapshot(s=>{if(epoch!==phoneSubscriptionEpoch)return;phoneReceipts=s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.updatedAt?.seconds||0)-(a.updatedAt?.seconds||0)||(b.updatedAt?.nanoseconds||0)-(a.updatedAt?.nanoseconds||0));phoneLoaded=true;phoneRenderLedger();},e=>{console.error(e);phoneMessage('受付記録を取得できません。通信状態・権限を確認してください。',true);});
}
function initPhoneReception(){
  pt('phoneNewBtn').onclick=()=>{if(!phoneBusy&&confirm('入力中の内容を閉じ、新しい電話受付を始めますか？'))phoneNewRecord();};
  pt('phoneProductSearch').oninput=phoneSearchProduct;pt('phoneProduct').onchange=phoneProductChanged;pt('phoneAddItem').onclick=phoneAddItem;pt('phoneLookupCustomer').onclick=phoneFindCustomer;
  pt('phoneDraftBtn').onclick=()=>phoneSave('draft');pt('phoneReviewBtn').onclick=phoneReview;pt('phoneSaveBtn').onclick=()=>phoneSave('received');pt('phoneSearch').oninput=pt('phoneStatusFilter').onchange=phoneRenderLedger;
  for(const id of Object.values(phoneFieldIds))pt(id).addEventListener('input',()=>{phoneLookupGeneration++;if(['phoneCustomerType','phoneCustomerCode','phoneTel'].includes(id))pt('phoneCandidates').replaceChildren();phoneInvalidateReview();});
  for(const id of ['phonePack','phoneBoxes','phoneLoose','phoneUnitPrice','phoneBoxPrice'])pt(id).addEventListener('input',phoneInvalidateReview);
  pt('phoneProductSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();phoneSearchProduct();pt('phoneBoxes').focus();}});
  auth.onAuthStateChanged(user=>{if(!user){phoneSubscriptionEpoch++;if(phoneUnsubscribe)phoneUnsubscribe();phoneUnsubscribe=null;phoneReceipts=[];phoneNewRecord();phoneRenderLedger();}});phoneNewRecord();
}

// 紙製御み霊箱と防災用品は運用中。その他の商品は棚卸し後に明示的に開始する。
let shippingAllEnabled=false, shippingPolicyBusy=false;
function shippingPaperBox(product) {
  return String(product?.name??product?.productName??"").normalize("NFKC").replace(/\s+/g,"").includes("紙製御み霊箱");
}
function shippingProductForItem(item) { return allProducts.find(p=>p.id===item.productId)||item; }
function shippingRequiresInspection(item) { return shippingPaperBox(shippingProductForItem(item)); }
function shippingProductActive(product,control) {
  return control?.shippingAllEnabled===true || shippingPaperBox(product) || categoryLabel(product?.category)==="防災用品";
}
function requireShippingActive(product,control) {
  if(!shippingProductActive(product,control))throw Error(`棚卸し後の出荷運用開始前です：${product.name||product.productName||"商品"}。紙製御み霊箱・防災用品以外はまだ出荷確定できません`);
}
function shippingRequiredMask(s) { return (s.items||[]).map(shippingRequiresInspection); }
function renderShippingPolicy() {
  const status=document.getElementById("shippingPolicyStatus"),button=document.getElementById("shippingStartAllBtn");
  if(status)status.textContent=!inventoryControlReady?"出荷運用設定を確認中です。":shippingAllEnabled
    ?"全商品の出荷・在庫連動を運用中です。紙製御み霊箱だけJAN検品を行い、その他の商品は数量確認後に出荷確定します。"
    :"紙製御み霊箱と防災用品の出荷・在庫連動を運用中です。紙製御み霊箱はJAN検品後に出荷確定します。その他の商品は棚卸し後に開始してください。開始待ち商品を含む伝票は出荷確定できません。";
  if(button){button.hidden=shippingAllEnabled;button.disabled=shippingPolicyBusy||!inventoryControlReady||inventoryResetLocked;}
  const s=allSlips.find(s=>s.id===openSlipId);
  if(s?.type==="out")syncInspectionCounts();
}
async function startAllShipping() {
  if(shippingPolicyBusy||!inventoryWritesAllowed())return;
  if(!confirm("棚卸し後の在庫数は確定しましたか？ 全商品の出荷・在庫連動を開始します。過去の伝票は自動処理されず、今後の出荷確定時から在庫を減らします。"))return;
  shippingPolicyBusy=true;renderShippingPolicy();
  try{
    await db.runTransaction(async tx=>{
      const control=await requireNoActiveReset(tx);
      if(control.shippingAllEnabled===true)return;
      tx.set(inventoryControlRef(),{shippingAllEnabled:true,shippingStartedAt:stamp(),shippingStartedBy:currentStaffName},{merge:true});
    });
    shippingAllEnabled=true;renderShippingPolicy();showToast("全商品の出荷・在庫連動を開始しました");
  }catch(e){showToast(e.message||"運用を開始できませんでした。通信状態を確認してください");}
  finally{shippingPolicyBusy=false;renderShippingPolicy();}
}
function initShippingPolicy() {
  document.getElementById("shippingStartAllBtn").addEventListener("click",startAllShipping);
  renderShippingPolicy();
}

window.KOBUNSHA_APP_VERSION = "2026-12-10-operations-v63";
// 在庫一覧：色別の商品・並び替え・選択印刷。既存の商品ID/JAN/コードは変更しない。
function inventoryStockAudit(before, after, staff=currentStaffName) {
  before=Number(before);after=Number(after);
  if(!Number.isSafeInteger(before)||!Number.isSafeInteger(after))throw Error("在庫変更数を確認してください");
  if(before===after)return {};
  return {stockUpdatedAt:firebase.firestore.FieldValue.serverTimestamp(),stockUpdatedBy:staff||"",stockChangeBefore:before,stockChangeAfter:after,stockChangeDelta:after-before};
}
function inventoryChangeHtml(p) {
  const recorded=inventoryStockTime(p)>0,delta=p.stockChangeDelta;
  const amount=recorded&&Number.isSafeInteger(delta)?`${delta>0?"＋":delta<0?"−":"±"}${Math.abs(delta).toLocaleString("ja-JP")}${escapeHtml(p.unit||"個")}`:"増減数は未記録";
  return `<div class="inventory-stock-change"><span>${escapeHtml(inventoryStockDate(p))}</span><span>${recorded?escapeHtml(p.stockUpdatedBy||"担当者未記録"):""} ${amount}</span></div>`;
}
function productVariantFields(p) {
  const color=String(p.color||"").trim(),full=String(p.name||"");
  // 既存データは明示された色だけを分離する。色を推測して書き換えない。
  const name=color&&full.endsWith(color)?full.slice(0,-color.length).trimEnd():full;
  return {name,color};
}
function productVariantData(name,color) {
  name=String(name||"").trim();color=String(color||"").trim();
  return {name:name?(color?name+"　"+color:name):"",color};
}
function inventoryStockTime(p) {
  const t=p.stockUpdatedAt;
  if(t?.toMillis)return t.toMillis();
  if(t?.toDate)return t.toDate().getTime();
  return typeof t?.seconds==="number"?t.seconds*1000:0;
}
function inventoryStockDate(p) {
  const time=inventoryStockTime(p);
  return time?formatDateTime(new Date(time)):"未記録（旧データ）";
}
function inventorySortProducts(products) {
  const field=document.getElementById("inventorySort").value||"name";
  const direction=document.getElementById("inventorySortDirection").value==="desc"?-1:1;
  const compare=(a,b)=>String(a??"").localeCompare(String(b??""),"ja",{numeric:true,sensitivity:"base"});
  return [...products].sort((a,b)=>{
    if(field==="stockUpdatedAt"){
      const at=inventoryStockTime(a),bt=inventoryStockTime(b);
      if(!at!==!bt)return at?-1:1; // 未記録はどちらの順でも末尾
      if(at!==bt)return (at-bt)*direction;
    }else if(field==="currentStock"){
      const delta=Number(a.currentStock||0)-Number(b.currentStock||0);if(delta)return delta*direction;
    }else{
      const delta=compare(field==="category"?categoryLabel(a.category):a[field],field==="category"?categoryLabel(b.category):b[field]);if(delta)return delta*direction;
    }
    return compare(a.code,b.code)||compare(a.name,b.name)||compare(a.id,b.id);
  });
}
function inventoryPrintSnapshot() {
  return inventorySortProducts(allProducts.filter(p=>bulkSelected.has(p.id))).map(p=>({code:String(p.code||"―"),name:String(p.name||"商品名未登録"),stock:Number(p.currentStock??0),price:Number(p.price??0)}));
}
function inventoryPrintMarkup(rows,date) {
  return `<h1>商品在庫一覧</h1><p>印刷日時：${escapeHtml(date)}　選択：${rows.length}商品</p><table><thead><tr><th>商品コード</th><th>商品名</th><th>在庫数</th><th>単価</th></tr></thead><tbody>`+
    rows.map(p=>`<tr><td>${escapeHtml(p.code)}</td><td>${escapeHtml(p.name)}</td><td class="number">${p.stock.toLocaleString("ja-JP")}</td><td class="number">¥${p.price.toLocaleString("ja-JP")}</td></tr>`).join("")+`</tbody></table>`;
}
function clearInventoryPrint() {
  document.body.classList.remove("inventory-print");
  document.getElementById("activeInventoryPaperStyle")?.remove();
}
function printSelectedInventory() {
  const rows=inventoryPrintSnapshot();
  if(!rows.length)return showToast("印刷する商品にチェックを入れてください");
  clearInventoryPrint();clearLabelPaperSize();clearInspectionPaperSize();
  const sheet=document.getElementById("inventoryPrintSheet");
  sheet.innerHTML=inventoryPrintMarkup(rows,formatDateTime(new Date()));
  document.body.classList.remove("label-print","slip-print","work-print","prepared-print","order-print");
  document.body.classList.add("inventory-print");
  const style=document.createElement("style");style.id="activeInventoryPaperStyle";
  style.textContent="@page { size:A4 portrait; margin:12mm; }";
  document.head.appendChild(style);
  setTimeout(()=>{try{window.print();}catch(e){clearInventoryPrint();showToast("印刷画面を開けませんでした");}},50);
}
function initInventoryTools() {
  for(const id of ["inventorySort","inventorySortDirection"])document.getElementById(id).addEventListener("change",renderProductList);
  document.getElementById("inventoryPrintBtn").addEventListener("click",printSelectedInventory);
  window.addEventListener("afterprint",clearInventoryPrint);
}
// 入荷予定は元の発注を参照する。予定の表示・登録では在庫を増やさない。
const INCOMING_WAIT_KIND="incoming-wait-v1";
function incomingAttr(value) {return escapeHtml(String(value??"" )).replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
let incomingSources={orders:"loading",disaster:"loading"};
let incomingOrderDisplayed=null;
let incomingBusy=false,incomingEditingId=null,incomingEditingState=null,incomingCreateToken="";
function incomingRecordState(record) {
  return JSON.stringify([record.kind||"",record.status,record.revision||0,record.partner||record.party||"",record.expectedDate||"",record.memo||record.note||"",(record.items||[]).map(i=>[i.productId,i.qty,i.receivedQty??0,i.code||"",i.productName||"",i.unit||""])]);
}
function incomingOpen(record,source) {
  return ["ordered","part_received"].includes(record.status) &&
    (source==="disaster"?record.kind==="disaster-purchase-v1":record.kind!==PHONE_KIND&&record.type!=="phone-reception");
}
function incomingRows(orders=allOrders,disaster=disasterRecords) {
  const rows=[],seen=new Set();
  for(const [source,records] of [["order",orders],["disaster",disaster]])for(const record of records){
    if(!incomingOpen(record,source))continue;
    (record.items||[]).forEach((item,index)=>{
      const key=JSON.stringify([source,record.id,index]);if(seen.has(key))return;seen.add(key);
      const qty=Number(item.qty),received=Number(item.receivedQty??0);
      if(!Number.isSafeInteger(qty)||!Number.isSafeInteger(received)||qty<0||received<0||received>qty){rows.push({source,record,item,index,key,error:true,remaining:0});return;}
      const remaining=qty-received;if(!remaining)return;
      rows.push({source,record,item,index,key,remaining,received,qty,expectedDate:record.expectedDate||"",supplier:record.partner||record.party||"",state:incomingRecordState(record)});
    });
  }
  return rows;
}
let incomingCacheOrders=null,incomingCacheDisaster=null,incomingSummaryCache=new Map();
function incomingSummary(productId) {
  if(incomingCacheOrders!==allOrders||incomingCacheDisaster!==disasterRecords){
    incomingCacheOrders=allOrders;incomingCacheDisaster=disasterRecords;incomingSummaryCache=new Map();
    for(const r of incomingRows()){
      const id=r.item.productId,summary=incomingSummaryCache.get(id)||{qty:0,dates:[],error:false};summary.qty+=r.remaining;summary.error=summary.error||r.error||!Number.isSafeInteger(summary.qty);
      if(!r.error&&!summary.dates.includes(r.expectedDate||"未定"))summary.dates.push(r.expectedDate||"未定");incomingSummaryCache.set(id,summary);
    }
    for(const summary of incomingSummaryCache.values())summary.dates.sort((a,b)=>a==="未定"?1:b==="未定"?-1:a.localeCompare(b));
  }
  return {...(incomingSummaryCache.get(productId)||{qty:0,dates:[],error:false}),complete:Object.values(incomingSources).every(v=>v==="ready")};
}
function incomingQtyText(id) {
  const s=incomingSummary(id);if(s.error)return "要確認";
  return s.complete?s.qty.toLocaleString("ja-JP"):(s.qty?s.qty.toLocaleString("ja-JP")+"（集計未完了）":"読込中・未取得");
}
function incomingDateText(id) {
  const s=incomingSummary(id);return (s.dates.join("、")||"―")+(s.complete?"":"（集計未完了）");
}
// 発注画面・入荷待ち欄の両方がこの関数へ入る。分納は今回分だけ加算する。
async function commitIncomingReceipt(source,id,quantities,expectedState,staff=currentStaffName) {
  if(!["order","disaster"].includes(source)||typeof id!=="string"||!id||id.includes("/"))throw Error("入荷元を確認してください");
  if(!Array.isArray(quantities)||!quantities.length)throw Error("今回の入荷数量を入力してください");
  const entered=quantities.map((q,n)=>inventoryQuantity(q,"今回入荷数"));
  if(!entered.some(q=>q>0))throw Error("今回入荷数を1以上で入力してください（入荷しない明細は0）");
  const ref=db.collection(source==="order"?ORDERS_COLLECTION:DISASTER_MOVEMENTS).doc(id);
  return db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);
    const doc=await tx.get(ref);if(!doc.exists)throw Error("発注が削除されています");const record=doc.data();
    if(!incomingOpen(record,source)||incomingRecordState(record)!==expectedState)throw Error("入荷状況・予定内容が変わりました。最新の内容を確認してください");
    if(!Array.isArray(record.items)||record.items.length!==entered.length)throw Error("明細が変わりました。開き直してください");
    const items=record.items.map((i,n)=>{const qty=inventoryQuantity(i.qty,"予定数"),before=inventoryQuantity(i.receivedQty??0,"累計入荷数");if(before>qty||entered[n]>qty-before)throw Error("未入荷数を超えています："+i.productName);return {...i,receivedQty:before+entered[n]};});
    const totals=new Map();for(let n=0;n<items.length;n++){if(!entered[n])continue;const i=items[n];if(typeof i.productId!=="string"||!i.productId||i.productId.includes("/"))throw Error("商品を確認してください");totals.set(i.productId,inventoryQuantity((totals.get(i.productId)||0)+entered[n],"合計入荷数"));}
    if(totals.size+items.filter((_,n)=>entered[n]).length+1>490)throw Error("明細が多すぎます。分けて登録してください");
    const products=await Promise.all([...totals].map(async ([productId,qty])=>{const productRef=db.collection(COLLECTION).doc(productId),p=await tx.get(productRef);if(!p.exists)throw Error("商品が削除されています："+productId);const next=inventoryStockQuantity(p.data().currentStock??0,"現在庫")+qty;inventoryStockQuantity(next,"反映後在庫");return {productId,ref:productRef,next,before:Number(p.data().currentStock??0)};}));
    const completed=items.every(i=>i.receivedQty===Number(i.qty));
    for(const p of products)tx.update(p.ref,{currentStock:p.next,...inventoryStockAudit(p.before,p.next,staff)});
    items.forEach((i,n)=>{if(!entered[n])return;tx.set(db.collection(MOVEMENTS_COLLECTION).doc(`incoming-${source}-${id}-${n}-${i.receivedQty}`),{productId:i.productId,productCode:i.code||"",productName:i.productName||"",unit:i.unit||"個",type:"in",qty:entered[n],note:`${source==="disaster"?"防災発注":record.kind===INCOMING_WAIT_KIND?"入荷待ち":"発注"} ${record.orderNumber||record.reference||id}：今回 ${entered[n]}／累計 ${i.receivedQty}／未入荷 ${Number(i.qty)-i.receivedQty}`,incomingSource:source,incomingRecordId:id,incomingItemIndex:n,staff,createdAt:firebase.firestore.FieldValue.serverTimestamp()});});
    tx.update(ref,{items,status:completed?"received":"part_received",revision:Number(record.revision||0)+1,lastReceivedAt:firebase.firestore.FieldValue.serverTimestamp(),lastReceivedBy:staff,...(completed?{receivedAt:firebase.firestore.FieldValue.serverTimestamp(),receivedBy:staff}:{})});
    return {items,status:completed?"received":"part_received"};
  });
}
async function saveIncomingManual(input,id,expectedState=null) {
  const qty=inventoryQuantity(input.qty,"入荷予定数");if(!qty)throw Error("入荷予定数は1以上で入力してください");
  if(input.expectedDate&&!s1ValidDate(input.expectedDate))throw Error("入荷予定日を確認してください");
  const ref=db.collection(ORDERS_COLLECTION).doc(id),signature=JSON.stringify([input.productId,qty,input.expectedDate,input.supplier,input.note]);
  return db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);const doc=await tx.get(ref),old=doc.exists?doc.data():null;
    if(!expectedState&&old){if(old.incomingCreateState===signature)return id;throw Error("登録番号が重複しています。「新規入力」からやり直してください");}
    if(expectedState&&(!old||old.kind!==INCOMING_WAIT_KIND||!incomingOpen(old,"order")||incomingRecordState(old)!==expectedState))throw Error("入荷待ちの内容が変わりました。最新の内容を確認してください");
    if(old&&old.items[0].productId!==input.productId)throw Error("登録後の商品は変更できません。未入荷分を取消し、新しく登録してください");
    if(typeof input.productId!=="string"||!input.productId||input.productId.includes("/"))throw Error("商品を選択してください");
    const product=await tx.get(db.collection(COLLECTION).doc(input.productId));if(!product.exists)throw Error("商品が削除されています");
    const p=product.data(),received=inventoryQuantity(old?.items?.[0]?.receivedQty??0,"累計入荷数");if(qty<received)throw Error("予定数を入荷済みの累計より少なくできません");
    const data={kind:INCOMING_WAIT_KIND,orderNumber:old?.orderNumber||"入荷待ち-"+id.slice(-8),partner:input.supplier||"",expectedDate:input.expectedDate||"",memo:input.note||"",items:[{productId:input.productId,productName:p.name||"",code:p.code||"",unit:p.unit||"個",qty,receivedQty:received}],status:received===qty?"received":received?"part_received":"ordered",revision:Number(old?.revision||0)+1,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:currentStaffName};
    if(old)tx.update(ref,data);else tx.set(ref,{...data,incomingCreateState:signature,staff:currentStaffName,createdAt:firebase.firestore.FieldValue.serverTimestamp()});return id;
  });
}
async function cancelIncomingManual(record) {
  return db.runTransaction(async tx=>{await requireNoActiveReset(tx);const ref=db.collection(ORDERS_COLLECTION).doc(record.id),d=await tx.get(ref);if(!d.exists||d.data().kind!==INCOMING_WAIT_KIND||!incomingOpen(d.data(),"order")||incomingRecordState(d.data())!==incomingRecordState(record))throw Error("入荷状況が変わりました。最新の内容を確認してください");tx.update(ref,{status:"cancelled",revision:Number(d.data().revision||0)+1,cancelledAt:firebase.firestore.FieldValue.serverTimestamp(),cancelledBy:currentStaffName});});
}
function incomingStatus(message,error=false) {const e=document.getElementById("incomingStatus");e.textContent=message;e.className=error?"invoice-action-error":"invoice-action-info";}
function incomingSetBusy(value) {incomingBusy=value;document.getElementById("incomingForm").disabled=value;document.getElementById("incomingNewBtn").disabled=value;document.getElementById("incomingRows").querySelectorAll("button,input").forEach(e=>e.disabled=value);}
function incomingRefreshProducts() {
  const select=document.getElementById("incomingProduct"),value=select.value,search=document.getElementById("incomingProductSearch").value.normalize("NFKC").trim().toLowerCase();
  select.innerHTML='<option value="">商品・色を選択</option>'+allProducts.filter(p=>p.id===value||!search||[p.name,p.code,p.barcode].some(v=>String(v||"").normalize("NFKC").toLowerCase().includes(search))).map(p=>`<option value="${incomingAttr(p.id)}">${escapeHtml(p.code||"")} ${escapeHtml(p.name||"")}</option>`).join("");select.value=value;
}
function incomingNew() {
  incomingEditingId=null;incomingEditingState=null;incomingCreateToken="incoming-"+crypto.randomUUID();
  for(const id of ["incomingProduct","incomingProductSearch","incomingQty","incomingDate","incomingSupplier","incomingNote"])document.getElementById(id).value="";
  document.getElementById("incomingProduct").disabled=false;document.getElementById("incomingSaveBtn").textContent="入荷待ちを登録（在庫は増えません）";incomingStatus("");incomingRefreshProducts();
}
function editIncomingManual(record) {
  if(incomingBusy)return;incomingEditingId=record.id;incomingEditingState=incomingRecordState(record);const item=record.items[0];
  document.getElementById("incomingProductSearch").value="";incomingRefreshProducts();document.getElementById("incomingProduct").value=item.productId;document.getElementById("incomingProduct").disabled=true;
  document.getElementById("incomingQty").value=item.qty;document.getElementById("incomingDate").value=record.expectedDate||"";document.getElementById("incomingSupplier").value=record.partner||"";document.getElementById("incomingNote").value=record.memo||"";document.getElementById("incomingSaveBtn").textContent="予定内容を変更（在庫は変わりません）";
  incomingStatus(`累計入荷済み：${item.receivedQty||0}${item.unit||"個"}。予定数は累計入荷数以上で入力してください。`);document.getElementById("incomingForm").scrollIntoView?.({block:"nearest"});
}
async function incomingSave() {
  if(incomingBusy||!inventoryWritesAllowed())return;
  const input={productId:document.getElementById("incomingProduct").value,qty:document.getElementById("incomingQty").value,expectedDate:document.getElementById("incomingDate").value,supplier:document.getElementById("incomingSupplier").value.trim(),note:document.getElementById("incomingNote").value.trim()};
  incomingSetBusy(true);try{await saveIncomingManual(input,incomingEditingId||incomingCreateToken,incomingEditingState);incomingNew();incomingStatus("入荷待ちを保存しました。現在庫は変わりません。");}catch(e){incomingStatus(e.message||"保存結果を確認できません。再実行前に一覧を確認してください。",true);}finally{incomingSetBusy(false);document.getElementById("incomingProduct").disabled=!!incomingEditingId;renderIncomingList();}
}
function renderIncomingList(force=false) {
  const host=document.getElementById("incomingRows");if(!host||incomingBusy)return;
  const drafts=new Map([...host.querySelectorAll("tr")].map(r=>[r.dataset.key,{value:r.querySelector(".incoming-receive-qty")?.value||"",state:r.dataset.state}]));
  const term=document.getElementById("incomingSearch").value.normalize("NFKC").trim().toLowerCase(),rows=incomingRows().filter(r=>!term||[r.item.code,r.item.productName,r.supplier,r.record.orderNumber,r.record.reference].some(v=>String(v||"").normalize("NFKC").toLowerCase().includes(term))).sort((a,b)=>(a.expectedDate||"9999").localeCompare(b.expectedDate||"9999")||String(a.item.code||"").localeCompare(String(b.item.code||""),"ja",{numeric:true}));
  host.innerHTML=rows.map((r,n)=>{const d=drafts.get(r.key),stale=!force&&!!d?.value&&d.state!==r.state;return `<tr data-key="${incomingAttr(r.key)}" data-state="${incomingAttr(stale?d.state:r.state||"")}"><td>${r.source==="disaster"?"防災発注":r.record.kind===INCOMING_WAIT_KIND?"手入力の入荷待ち":"発注管理"}<br>${escapeHtml(r.record.orderNumber||r.record.reference||r.record.id)}</td><td>${escapeHtml(r.item.code||"")}<br>${incomingAttr(r.item.productName||"")}</td><td>${escapeHtml(r.supplier||"―")}<br>${escapeHtml(r.expectedDate||"未定")}</td><td>${r.qty??"―"}／${r.received??"―"}／<strong>${r.error?"要確認":r.remaining}</strong>${escapeHtml(r.item.unit||"個")}</td><td>${r.error?"数量に不整合があります。元の記録を確認してください。":`<input class="incoming-receive-qty" type="number" min="1" step="1" max="${r.remaining}" value="${incomingAttr(!force?d?.value||"":"")}" placeholder="今回入荷数" aria-label="${incomingAttr(r.item.productName||"")}の今回入荷数"><button type="button" class="btn-secondary-inline incoming-receive" data-index="${n}" ${stale?"disabled":""}>今回分を入庫・在庫に反映</button>${stale?'<p class="invoice-action-error">元の数量が更新されました。「一覧を更新」で確認してください。</p>':""}`}</td><td>${r.record.kind===INCOMING_WAIT_KIND?`<button type="button" class="btn-secondary-inline incoming-edit" data-index="${n}">予定を変更</button><button type="button" class="btn-secondary-inline incoming-cancel" data-index="${n}">未入荷分を取消</button>`:`<button type="button" class="btn-secondary-inline incoming-open" data-index="${n}">元の発注を開く</button>`}</td></tr>`;}).join("")||'<tr><td colspan="6">入荷待ちはありません。</td></tr>';
  host.querySelectorAll(".incoming-receive").forEach(b=>b.onclick=async()=>{if(incomingBusy||!inventoryWritesAllowed())return;const r=rows[Number(b.dataset.index)],q=b.closest("tr").querySelector(".incoming-receive-qty").value;try{const qty=inventoryQuantity(q,"今回入荷数");if(!qty||qty>r.remaining)throw Error("今回入荷数を1以上、未入荷数以下で入力してください");if(!confirm(`${r.item.productName}\n今回 ${qty}${r.item.unit||"個"}を入庫して在庫へ加算します。よろしいですか？`))return;incomingSetBusy(true);const quantities=r.record.items.map((_,i)=>i===r.index?qty:0);await commitIncomingReceipt(r.source,r.record.id,quantities,r.state);b.closest("tr").querySelector(".incoming-receive-qty").value="";incomingStatus("今回の入荷分だけ在庫へ加算しました。未入荷分は引き続き入荷待ちです。");}catch(e){incomingStatus(e.message||"反映結果を確認できません。再実行前に履歴と残数を確認してください。",true);}finally{incomingSetBusy(false);renderIncomingList();}});
  host.querySelectorAll(".incoming-edit").forEach(b=>b.onclick=()=>editIncomingManual(rows[Number(b.dataset.index)].record));
  host.querySelectorAll(".incoming-cancel").forEach(b=>b.onclick=async()=>{if(incomingBusy||!inventoryWritesAllowed())return;const r=rows[Number(b.dataset.index)];if(!confirm(`${r.item.productName}の未入荷分 ${r.remaining}${r.item.unit||"個"}を取り消します。入荷済みの在庫は戻しません。よろしいですか？`))return;incomingSetBusy(true);try{await cancelIncomingManual(r.record);incomingStatus("未入荷分を取り消しました。入荷済みの在庫・履歴は残ります。");}catch(e){incomingStatus(e.message,true);}finally{incomingSetBusy(false);renderIncomingList();}});
  host.querySelectorAll(".incoming-open").forEach(b=>b.onclick=()=>{const r=rows[Number(b.dataset.index)];if(r.source==="order")openOrderDetailModal(r.record.id);else{switchTab("disaster");const mode=document.getElementById("dsMode");if(disasterMode!=="purchase"){mode.value="purchase";mode.onchange();if(disasterMode!=="purchase")return;}document.getElementById("dsSearch").value=r.record.reference||r.record.party||"";renderDisaster();}});
  document.getElementById("incomingCount").textContent=`未入荷明細：${rows.length}件（予定日にかかわらず全未入荷分を表示）`;
}
function refreshFestivalIncomingDisplay() {
  const body=document.getElementById("festivalRows");if(!body)return;for(const row of body.querySelectorAll("tr")){const cell=row.querySelector(".festival-incoming");if(cell){cell.textContent=incomingQtyText(row.dataset.id)+"\n"+incomingDateText(row.dataset.id);cell.title="予定日："+incomingDateText(row.dataset.id);}}
}
function refreshIncomingViews() {
  const node=document.getElementById("incomingLoadStatus");if(!node)return;
  node.textContent=Object.values(incomingSources).every(v=>v==="ready")?"入荷予定数＝手入力の入荷待ち＋通常発注＋防災発注の未入荷残数。予定だけでは現在庫に含めません。":Object.values(incomingSources).some(v=>v==="error")?"入荷予定の一部を取得できません。通信・権限を確認し再読み込みしてください。集計は未完了です。":"入荷予定を読み込み中です。集計完了までお待ちください。";
  renderIncomingList();renderProductList();refreshFestivalIncomingDisplay();
}
function initIncomingWait() {
  document.getElementById("incomingNewBtn").addEventListener("click",incomingNew);document.getElementById("incomingSaveBtn").addEventListener("click",incomingSave);
  document.getElementById("incomingProductSearch").addEventListener("input",incomingRefreshProducts);
  document.getElementById("incomingProduct").addEventListener("change",()=>{const p=allProducts.find(p=>p.id===document.getElementById("incomingProduct").value);document.getElementById("incomingSupplier").value=p?.supplier||"";});
  document.getElementById("incomingSearch").addEventListener("input",()=>renderIncomingList());document.getElementById("incomingRefreshBtn").addEventListener("click",()=>renderIncomingList(true));
  document.getElementById("incomingShowBtn").addEventListener("click",()=>{const panel=document.getElementById("incomingPanel");panel.open=true;panel.scrollIntoView?.({block:"start"});document.getElementById("incomingProductSearch").focus();});
  document.getElementById("festivalProgressFilter").addEventListener("change",()=>applyWorkTableView("festival"));
  auth.onAuthStateChanged(user=>{incomingSources={orders:"loading",disaster:"loading"};if(!user){allOrders=[];incomingNew();}});incomingNew();
}
function festivalProgressKey(row) {
  if(!festivalIsNew(festivalRecord)&&festivalRecord?.status==="prepared")return "legacy";
  const planned=Number(row.querySelector(".qty")?.value||0),posted=Number(row.querySelector(".completedQty")?.value||0);
  return posted>0?(planned>0&&posted<planned?"partial":"done"):(planned>0?"waiting":"unset");
}

// 防災用品の一括入力。商品IDごとの下書きを保持し、保存時に明細を丸ごと照合する。
let dsBulkDrafts=new Map(),dsBulkRendered=new Map(),dsBulkFingerprint="";
const dsBulkFields=["boxes","loose","pack","unitPrice","boxPrice"];
function dsBulkAttr(value){return escapeHtml(String(value??"")).replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
function dsBulkDefaults(p){
  const pack=Number(p.disasterPackSize||1),price=Number(p.price||0),purchase=disasterMode==="purchase";
  return {id:p.id,mode:disasterMode,product:{...p},masterState:disasterMasterState(p),boxes:"",loose:"",pack:String(pack),unitPrice:String(purchase?(p.purchasePrice??""):price),boxPrice:String(purchase?(p.disasterPurchaseBoxPrice??""):(p.disasterBoxPrice??price*pack))};
}
function dsBulkSelected(d){return [d.boxes,d.loose].some(v=>String(v??"").trim()!==""&&Number(v)!==0);}
function dsBulkHasDrafts(){return dsBulkDrafts.size>0||dsInlineHasInput();}
function dsBulkItem(d,products=allProducts){
  if(!dsBulkSelected(d))return null;
  const p=products.find(p=>p.id===d.id);
  if(!p||!disasterEligible(p))throw Error("商品が削除されたか防災用品以外へ変更されました。数量をクリアして商品一覧を確認してください");
  if(d.mode!==disasterMode)throw Error("入力区分が変わりました。新しい入力からやり直してください");
  if(d.masterState!==disasterMasterState(p))throw Error("商品情報が更新されました。数量を確認して「商品情報更新」を押してください");
  const q=disasterQuantity(String(d.boxes).trim()===""?0:d.boxes,String(d.loose).trim()===""?0:d.loose,d.pack);
  const unitPrice=disasterMoney(d.unitPrice===""&&q.looseQty===0?0:d.unitPrice,"ばら単価"),boxPrice=disasterMoney(d.boxPrice===""&&q.boxQty===0?0:d.boxPrice,"箱単価"),amount=q.boxQty*boxPrice+q.looseQty*unitPrice;
  if(!Number.isFinite(amount)||amount>Number.MAX_SAFE_INTEGER)throw Error("金額が大きすぎます。数量・単価を確認してください");
  return {productId:p.id,productName:p.name||"",code:String(p.code||""),unit:p.unit||"個",...q,unitPrice,boxPrice,amount,receivedQty:0,masterState:d.masterState};
}
function collectDsBulkItems(){
  dsInlineCheck();
  const items=[];let total=0;
  for(const d of dsBulkDrafts.values()){
    try{const item=dsBulkItem(d);if(!item)continue;items.push(item);total+=item.amount;if(total>Number.MAX_SAFE_INTEGER)throw Error("合計金額が大きすぎます");}
    catch(e){throw Error(`${d.product.code||""} ${d.product.name||"商品"}：${e.message}`);}
  }
  if(items.length>100)throw Error("1件の注文・発注は100商品までです。分けて登録してください");
  return items;
}
function applyDsBulk(quiet=false){
  if(disasterBusy)return false;
  try{dsInlineCheck();const items=collectDsBulkItems();disasterCart=items;renderDisasterCart();if(!quiet)disasterStatus(`${items.length}商品の入力を明細へ反映しました。相手先・数量・金額を確認して登録してください。在庫はまだ変わりません。`);return true;}
  catch(e){disasterStatus(e.message,true);return false;}
}
function dsBulkUpdateLabels(){
  const purchase=disasterMode==="purchase";
  $w("dsBulkUnitTitle").textContent=purchase?"仕入ばら単価（円）":"販売ばら単価（円）";
  $w("dsBulkBoxTitle").textContent=purchase?"仕入箱単価（円）":"販売箱単価（円）";
}
function dsBulkResult(d){
  try{const item=dsBulkItem(d);return {item,error:""};}catch(e){return {item:null,error:e.message};}
}
function dsBulkUpdateRow(row){
  const d=dsBulkDrafts.get(row.dataset.product)||dsBulkRendered.get(row.dataset.product);if(!d)return;
  const result=dsBulkResult(d),qty=row.querySelector(".ds-bulk-total"),amount=row.querySelector(".ds-bulk-amount"),error=row.querySelector(".ds-bulk-error"),refresh=row.querySelector(".ds-bulk-refresh");
  qty.textContent=result.item?`${result.item.qty.toLocaleString("ja-JP")}${result.item.unit}`:result.error?"要確認":"―";
  amount.textContent=result.item?"¥"+result.item.amount.toLocaleString("ja-JP"):result.error?"要確認":"―";
  error.textContent=result.error;error.hidden=!result.error;
  row.classList.toggle("ds-bulk-invalid",!!result.error);row.classList.toggle("ds-bulk-selected",dsBulkSelected(d));
  const p=allProducts.find(p=>p.id===d.id);refresh.hidden=!p||!disasterEligible(p)||d.masterState===disasterMasterState(p);
}
function dsBulkRefreshProduct(id){
  const p=allProducts.find(p=>p.id===id);if(!p||!disasterEligible(p))return disasterStatus("防災用品の商品情報がありません。数量をクリアしてください。",true);
  const old=dsBulkDrafts.get(id)||dsBulkRendered.get(id);if(!old)return;
  if(!confirm("数量は保持し、入数・ばら単価・箱単価を現在の商品情報に入れ替えます。変更後の数量・金額を確認してください。よろしいですか？"))return;
  dsBulkDrafts.set(id,{...dsBulkDefaults(p),boxes:old.boxes,loose:old.loose});for(const r of dsInlineRows)if(r.id===id){r.code=String(p.code||"");r.error="";}renderDsBulk();
}
let dsInlineRows=[],dsInlineSequence=0;
function dsCodeNormalize(value){return String(value??'').normalize('NFKC').trim();}
function dsInlineNew(code='',id=''){return {key:String(++dsInlineSequence),code,id,error:''};}
function dsInlineHasInput(){return dsInlineRows.some(r=>dsCodeNormalize(r.code));}
function dsInlineCheck(){
  for(const r of dsInlineRows)if(dsCodeNormalize(r.code)&&!r.id)throw Error(`商品コード「${r.code}」：${r.error||'商品・色を選択してください'}`);
}
function dsBulkLoadCart(){
  dsBulkDrafts=new Map();dsInlineRows=[];
  for(const i of disasterCart){const p=allProducts.find(p=>p.id===i.productId)||{id:i.productId,name:i.productName,code:i.code,unit:i.unit};dsBulkDrafts.set(i.productId,{...dsBulkDefaults(p),product:{...p},masterState:i.masterState??disasterMasterState(p),boxes:String(i.boxQty),loose:String(i.looseQty),pack:String(i.packSize),unitPrice:String(i.unitPrice),boxPrice:String(i.boxPrice)});dsInlineRows.push(dsInlineNew(String(i.code||p.code||''),i.productId));}
  dsBulkFingerprint='';renderDsBulk();
}
function dsBulkReset(){dsBulkDrafts=new Map();dsBulkRendered=new Map();dsInlineRows=[dsInlineNew()];dsBulkFingerprint='';$w('dsBulkSearch').value='';$w('dsBulkOnly').checked=false;renderDsBulk();}
function dsInlineMatches(r){const code=dsCodeNormalize(r.code);return code?allProducts.filter(p=>disasterEligible(p)&&dsCodeNormalize(p.code)===code):[];}
function dsInlineResolve(r,row,choice=''){
  const matches=dsInlineMatches(r),p=matches.length===1?matches[0]:matches.find(p=>p.id===(choice||r.id));
  const duplicate=p&&dsInlineRows.some(other=>other!==r&&other.id===p.id),next=p&&!duplicate?p.id:'';
  if(r.id!==next){if(r.id)dsBulkDrafts.delete(r.id);r.id=next;if(p&&next)dsBulkDrafts.set(next,dsBulkDefaults(p));}
  r.error=duplicate?'同じ商品が他の行にあります。数量を1行にまとめてください。':!dsCodeNormalize(r.code)?'':!matches.length?'在庫一覧に一致する防災用品がありません。':!p?'色・商品を選択してください。':'';
  if(row)dsInlinePaint(r,row);dsBulkSummary();return !!r.id;
}
function dsInlinePaint(r,row){
  const d=dsBulkDrafts.get(r.id),p=allProducts.find(p=>p.id===r.id)||d?.product,matches=dsInlineMatches(r),chooser=row.querySelector('.ds-inline-variant');
  if(r.id)row.dataset.product=r.id;else delete row.dataset.product;
  chooser.innerHTML='<option value="">色・商品を選択してください</option>'+matches.map(p=>`<option value="${dsBulkAttr(p.id)}">${safe(p.name||'商品名未登録')}</option>`).join('');chooser.hidden=matches.length<2;chooser.value=r.id||'';
  row.querySelector('.ds-inline-name').textContent=p?.name||'コードから自動表示';
  row.querySelector('.ds-bulk-stock').textContent=p?Number(p.currentStock||0).toLocaleString('ja-JP')+(p.unit||'個'):'―';
  for(const key of dsBulkFields){const input=row.querySelector(`input[data-field="${key}"]`);input.disabled=!d;input.value=d?.[key]??'';}
  const status=row.querySelector('.ds-inline-status');status.textContent=r.error||(!dsCodeNormalize(r.code)?'商品コードを入力してください':r.id?'商品一覧と一致しました':'商品を確認してください');
  status.className='ds-inline-status '+(r.error?'invoice-code-missing':'invoice-code-found');
  if(d)dsBulkUpdateRow(row);else{row.querySelector('.ds-bulk-error').hidden=true;row.querySelector('.ds-bulk-total').textContent='―';row.querySelector('.ds-bulk-amount').textContent='―';row.querySelector('.ds-bulk-refresh').hidden=true;row.classList.remove('ds-bulk-selected','ds-bulk-invalid');}
}
function dsBulkSummary(){
  let count=0,amount=0,errors=dsInlineRows.filter(r=>dsCodeNormalize(r.code)&&!r.id).length;
  for(const d of dsBulkDrafts.values()){if(!dsBulkSelected(d))continue;count++;const r=dsBulkResult(d);if(r.error){errors++;continue;}amount+=r.item.amount;}
  $w('dsBulkSummary').textContent=`入力済み ${count}商品 ／ ${errors?`金額未確定・要確認 ${errors}行`:'合計金額 ¥'+amount.toLocaleString('ja-JP')}（絞り込みで隠れている入力分も含みます）`;
}
function filterDsBulk(){
  const term=$w('dsBulkSearch').value.normalize('NFKC').trim().toLowerCase(),only=$w('dsBulkOnly').checked;let visible=0;
  for(const row of $w('dsBulkRows').querySelectorAll('tr[data-entry]')){
    const r=dsInlineRows.find(r=>r.key===row.dataset.entry),d=dsBulkDrafts.get(r.id),p=allProducts.find(p=>p.id===r.id)||d?.product;
    // 未解決のコード・空行は、入力と修正ができるよう常に表示する。
    const match=!r.id||((!term||[r.code,p?.name,p?.barcode].some(v=>String(v||'').normalize('NFKC').toLowerCase().includes(term)))&&(!only||(d&&dsBulkSelected(d))));row.hidden=!match;if(match)visible++;
  }
  $w('dsBulkCount').textContent=`表示 ${visible} / ${dsInlineRows.length}行`;
}
function dsBulkClearProduct(id){dsBulkDrafts.delete(id);dsInlineRows=dsInlineRows.filter(r=>r.id!==id);disasterCart=disasterCart.filter(i=>i.productId!==id);renderDisasterCart();renderDsBulk();}
function dsInlineDelete(key){
  if(disasterBusy)return;const r=dsInlineRows.find(r=>r.key===key);if(!r)return;
  if(r.id){dsBulkClearProduct(r.id);return;}dsInlineRows=dsInlineRows.filter(r=>r.key!==key);renderDsBulk();
}
function dsInlineAdd(){
  if(disasterBusy)return;let r=dsInlineRows.find(r=>!dsCodeNormalize(r.code)&&!r.id);if(!r){r=dsInlineNew();dsInlineRows.push(r);}renderDsBulk();
  for(const row of $w('dsBulkRows').querySelectorAll('tr[data-entry]'))if(row.dataset.entry===r.key){row.scrollIntoView?.({block:'nearest'});row.querySelector('input[data-field="code"]').focus();}
}
function renderDsBulk(){
  const body=$w('dsBulkRows');if(!body)return;
  const active=document.activeElement,focused=active?.closest?.('#dsBulkRows tr'),focus=focused?{key:focused.dataset.entry,field:active.dataset.field,start:active.selectionStart,end:active.selectionEnd}:null;
  // 外部の既存明細操作で追加された商品も同じ入力行へ復元する。
  for(const d of dsBulkDrafts.values())if(!dsInlineRows.some(r=>r.id===d.id))dsInlineRows.push(dsInlineNew(String(d.product.code||''),d.id));
  dsInlineRows=dsInlineRows.filter(r=>!r.id||dsBulkDrafts.has(r.id));if(!dsInlineRows.length)dsInlineRows=[dsInlineNew()];
  dsBulkRendered=new Map(dsBulkDrafts);body.replaceChildren();
  const make=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
  for(const r of dsInlineRows){
    const row=make('tr');row.dataset.entry=r.key;const fields={};
    const cell=()=>{const td=make('td');row.appendChild(td);return td;};
    const input=(td,key,label,type='text')=>{const n=make('input');n.type=type;n.dataset.field=key;n.setAttribute('aria-label',label);n.placeholder=label;td.appendChild(n);fields[key]=n;return n;};
    const codeCell=cell();input(codeCell,'code','商品コード').value=r.code;fields.code.autocomplete='off';codeCell.appendChild(make('small','ds-inline-status'));
    const nameCell=cell();nameCell.appendChild(make('div','ds-inline-name'));const chooser=make('select','ds-inline-variant');chooser.setAttribute('aria-label','色・商品を選択');nameCell.appendChild(chooser);const error=make('small','ds-bulk-error');error.setAttribute('role','status');nameCell.appendChild(error);
    const stock=cell();stock.className='ds-bulk-stock';
    for(const [key,label]of [['pack','1箱の入数'],['boxes','箱数'],['loose','ばら数'],['unitPrice','ばら単価'],['boxPrice','箱単価']]){const n=input(cell(),key,label,'number');n.min=key==='pack'?'1':'0';n.step=['unitPrice','boxPrice'].includes(key)?'any':'1';}
    cell().className='ds-bulk-total';cell().className='ds-bulk-amount';const actions=cell();const remove=make('button','btn-secondary-inline ds-bulk-clear');remove.type='button';remove.textContent='削除';remove.onclick=()=>dsInlineDelete(r.key);actions.appendChild(remove);
    const refresh=make('button','btn-secondary-inline ds-bulk-refresh');refresh.type='button';refresh.textContent='商品情報更新';refresh.onclick=()=>{if(!disasterBusy&&r.id)dsBulkRefreshProduct(r.id);};actions.appendChild(refresh);
    fields.code.addEventListener('input',()=>{if(disasterBusy)return;r.code=fields.code.value;dsInlineResolve(r,row);});
    fields.code.addEventListener('keydown',event=>{if(event.key!=='Enter'||event.isComposing)return;event.preventDefault();if(dsInlineResolve(r,row))fields[fields.unitPrice.value===''?'unitPrice':'boxes'].focus();else if(!chooser.hidden)chooser.focus();});
    chooser.addEventListener('change',()=>{if(!disasterBusy)dsInlineResolve(r,row,chooser.value);});
    for(const key of dsBulkFields){fields[key].addEventListener('input',()=>{if(disasterBusy||!r.id)return;const d={...dsBulkDrafts.get(r.id)};for(const f of dsBulkFields)d[f]=fields[f].value;
      if(disasterMode==='sale'&&(key==='unitPrice'||key==='pack')){d.boxPrice=disasterSaleBoxPrice(d.unitPrice,d.pack);fields.boxPrice.value=d.boxPrice;}
      dsBulkDrafts.set(r.id,d);dsBulkUpdateRow(row);dsBulkSummary();});fields[key].addEventListener('keydown',event=>{if(event.key!=='Enter'||event.isComposing)return;event.preventDefault();if(key==='boxes'){fields.loose.focus();return;}if(key==='loose'){try{dsInlineCheck();if(!dsBulkItem(dsBulkDrafts.get(r.id)))throw Error('箱数・ばら数を入力してください');dsInlineAdd();}catch(e){disasterStatus(e.message,true);}return;}fields.boxes.focus();});}
    body.appendChild(row);dsInlinePaint(r,row);
  }
  dsBulkFingerprint=JSON.stringify(allProducts.filter(disasterEligible).map(p=>[p.id,disasterMasterState(p)]));dsBulkUpdateLabels();filterDsBulk();dsBulkSummary();
  if(focus)for(const row of body.querySelectorAll('tr[data-entry]'))if(row.dataset.entry===focus.key){const n=row.querySelector(`input[data-field="${focus.field}"]`);n?.focus();if(typeof focus.start==='number'&&n?.type==='text')n.setSelectionRange?.(focus.start,focus.end);}
}
function refreshDsBulk(){
  const fingerprint=JSON.stringify(allProducts.filter(disasterEligible).map(p=>[p.id,disasterMasterState(p)]));if(fingerprint!==dsBulkFingerprint){renderDsBulk();return;}
  for(const row of $w('dsBulkRows').querySelectorAll('tr[data-product]')){const p=allProducts.find(p=>p.id===row.dataset.product);if(p)row.querySelector('.ds-bulk-stock').textContent=Number(p.currentStock||0).toLocaleString('ja-JP')+(p.unit||'個');}
}
function focusDsBulkProduct(id){$w('dsBulkSearch').value='';$w('dsBulkOnly').checked=false;filterDsBulk();for(const row of $w('dsBulkRows').querySelectorAll('tr[data-product]'))if(row.dataset.product===id){row.scrollIntoView?.({block:'nearest'});row.querySelector('input[data-field="boxes"]').focus();break;}}
function initDsBulkTools(){
  $w('dsInlineAdd').addEventListener('click',dsInlineAdd);
  $w('dsBulkSearch').addEventListener('input',filterDsBulk);$w('dsBulkOnly').addEventListener('change',filterDsBulk);$w('dsBulkApply').addEventListener('click',()=>applyDsBulk());
  $w('dsBulkClearAll').addEventListener('click',()=>{if(disasterBusy||!confirm('入力中の明細をクリアします。相手先・番号などは保持します。よろしいですか？'))return;disasterCart=[];renderDisasterCart();dsBulkReset();});
}


// 店内用EAN-13。商品ID・既存商品コードとは別に、重複しない番号を予約する。
const BARCODE_REGISTRY = "inventory_barcode_registry";
function eanCheckDigit(body) {
  if (!/^\d{12}$/.test(body)) throw Error("バーコード本体は12桁で指定してください");
  const sum = [...body].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return String((10 - sum % 10) % 10);
}
function validEan13(code) {
  return typeof code === "string" && /^\d{13}$/.test(code) && eanCheckDigit(code.slice(0, 12)) === code[12];
}
function ean13Bits(code) {
  if (!validEan13(code)) throw Error("13桁のバーコード番号・末尾の検査数字を確認してください");
  const left = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
  const parity = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"][Number(code[0])];
  const invert = value => [...value].map(bit => bit === "0" ? "1" : "0").join("");
  let bits = "101";
  for (let i = 1; i <= 6; i++) {
    const value = left[Number(code[i])];
    bits += parity[i - 1] === "L" ? value : [...invert(value)].reverse().join("");
  }
  bits += "01010";
  for (let i = 7; i < 13; i++) bits += invert(left[Number(code[i])]);
  return bits + "101";
}
function makeEanSvg(code) {
  const bits = ean13Bits(code), ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  // 95モジュール＋左右各11モジュールの白地。1モジュール0.30mm。
  svg.setAttribute("viewBox", "0 0 117 82");
  svg.setAttribute("width", "35.1mm");
  svg.setAttribute("height", "24.6mm");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "商品バーコード " + code);
  svg.setAttribute("shape-rendering", "crispEdges");
  const white = document.createElementNS(ns, "rect");
  white.setAttribute("width", "117"); white.setAttribute("height", "82"); white.setAttribute("fill", "white");
  svg.appendChild(white);
  [...bits].forEach((bit, i) => {
    if (bit !== "1") return;
    const bar = document.createElementNS(ns, "rect");
    bar.setAttribute("x", String(i + 11)); bar.setAttribute("y", "0");
    bar.setAttribute("width", "1");
    bar.setAttribute("height", (i < 3 || i >= 45 && i < 50 || i >= 92) ? "74.25" : "69.25");
    bar.setAttribute("fill", "black"); svg.appendChild(bar);
  });
  const digits = document.createElementNS(ns, "text");
  digits.setAttribute("x", "58.5"); digits.setAttribute("y", "80");
  digits.setAttribute("text-anchor", "middle"); digits.setAttribute("font-size", "8");
  digits.setAttribute("font-family", "Arial, sans-serif"); digits.setAttribute("fill", "black");
  digits.textContent = code; svg.appendChild(digits);
  return svg;
}
async function ensureProductBarcode(id, requested, changes, transfer) {
  const ref = db.collection(COLLECTION).doc(id);
  const registry = db.collection(BARCODE_REGISTRY);
  const result = await db.runTransaction(async tx => {
    await requireNoActiveReset(tx);
    const doc = await tx.get(ref);
    if (!doc.exists) throw Error("商品が削除されています");
    const product = doc.data();
    if (transfer && barcodeProductState(product) !== transfer.targetState) throw Error("変更先の商品情報が変わりました。編集画面を開き直してください");
    if (transfer && changes && changes.currentStock !== undefined && Number(changes.currentStock) !== Number(product.currentStock || 0)) throw Error("在庫数の変更と番号の付け替えは分けて行ってください。編集画面を開き直して現在庫を確認してください");
    let releaseOwner = null;
    let code = requested === undefined ? product.barcode || "" : String(requested).trim();
    let counter = null, next = null;
    if (!code) {
      // 空欄での編集保存は既存番号を保持。初回だけ20始まりを採番する。
      code = product.barcode || "";
      if (!code) {
        counter = await tx.get(registry.doc("_sequence"));
        next = counter.exists ? counter.data().next : 1;
        if (!Number.isSafeInteger(next) || next < 1 || next > 9999999999) throw Error("採番状態を確認してください");
        let found = false;
        for (let attempt = 0; attempt < 100 && next <= 9999999999; attempt++, next++) {
          const body = "20" + String(next).padStart(10, "0");
          const candidate = body + eanCheckDigit(body);
          const used = await tx.get(registry.doc(candidate));
          if (!used.exists) { code = candidate; found = true; break; }
        }
        if (!found) throw Error("採番できませんでした。管理者に確認してください");
      }
    }
    if (!validEan13(code)) throw Error("バーコードは検査数字を含む正しい13桁で入力してください");
    const allocated = await tx.get(registry.doc(code));
    if(allocated.exists && allocated.data().kind==="slip")throw Error("この番号は伝票呼出専用です。商品には設定できません");
    if(allocated.exists && allocated.data().kind==="inspection")throw Error("この番号は検品専用です。商品用バーコードには設定できません");
    if (allocated.exists && allocated.data().productId !== id) {
      const ownerId = allocated.data().productId;
      if (typeof ownerId !== "string" || !ownerId || ownerId.includes("/")) throw Error("番号台帳の使用先を確認できません。管理者に確認してください");
      const ownerRef = db.collection(COLLECTION).doc(ownerId);
      const ownerDoc = await tx.get(ownerRef);
      const owner = ownerDoc.exists ? ownerDoc.data() : null;
      const kind = !owner ? "orphan" : owner.barcode === code ? "current" : (owner.barcodeAliases || []).includes(code) ? "alias" : "inconsistent";
      if (transfer) {
        if (kind !== "alias" || transfer.fromProductId !== ownerId || barcodeProductState(owner) !== transfer.ownerState || !validEan13(owner.barcode)) throw Error("番号の使用先が変わりました。保存し直して確認してください");
        releaseOwner = {ref:ownerRef,id:ownerId,aliases:owner.barcodeAliases.filter(value=>value!==code)};
      } else {
        const description = owner ? "「"+(owner.name||"商品名未登録")+"」（商品コード "+(owner.code||"未登録")+"）" : "削除済みの商品";
        const message = kind === "alias" ? "番号 "+code+" は "+description+" の旧番号として登録されています。現在番号は "+owner.barcode+" です。"
          : kind === "current" ? "番号 "+code+" は "+description+" が現在使用しています。同じ番号は登録できません。"
          : "番号 "+code+" は "+description+" に予約されていますが、登録状態を確認できません。管理者に確認してください。";
        const error = Error(message);
        error.barcodeConflict = {kind,ownerId,ownerName:owner?.name||"商品名未登録",ownerCode:owner?.code||"未登録",currentBarcode:owner?.barcode||"",ownerState:owner?barcodeProductState(owner):null,targetState:barcodeProductState(product)};
        throw error;
      }
    }
    if (transfer && !releaseOwner) throw Error("番号の関連付けが変わりました。保存し直して確認してください");
    if (next !== null && allocated.exists) throw Error("自動採番の番号が予約済みです。管理者に確認してください");
    const aliases = [...new Set([...(product.barcodeAliases || []), ...(product.barcode && product.barcode !== code ? [product.barcode] : [])])].filter(value=>value!==code);
    if (changes && Number(changes.currentStock) < Number(product.reservedStock || 0) && Number(changes.currentStock) < Number(product.currentStock || 0)) throw Error("月始祭準備分を下回る在庫数にはできません");
    if (releaseOwner) tx.update(releaseOwner.ref,{barcodeAliases:releaseOwner.aliases});
    tx.set(registry.doc(code), { productId: id });
    if (next !== null) tx.set(registry.doc("_sequence"), { next: next + 1 });
    tx.update(ref, { ...(changes || {}), ...(changes?.currentStock !== undefined && Number(changes.currentStock) !== Number(product.currentStock||0) ? inventoryStockAudit(product.currentStock??0,changes.currentStock) : {}), barcode: code, barcodeAliases: aliases, barcodeFormat: "EAN13" });
    return { id, ...product, ...(changes || {}), barcode: code, barcodeAliases: aliases, _releasedOwner:releaseOwner?{id:releaseOwner.id,aliases:releaseOwner.aliases}:null };
  });
  const {_releasedOwner, ...updated} = result;
  const local = allProducts.find(p => p.id === id);
  if (local) Object.assign(local, updated);
  if (_releasedOwner) {
    const previous = allProducts.find(p=>p.id===_releasedOwner.id);
    if (previous) previous.barcodeAliases = _releasedOwner.aliases;
  }
  return updated;
}
function barcodeError(err) {
  console.error(err);
  showToast(err.code === "permission-denied" ? "バーコード用のFirestoreルール追加が必要です。READMEを確認してください" : err.message || "バーコード処理に失敗しました");
}
// 印字だけで商品名の末尾にある色を分離。商品マスタは変更しない。
function productLabelTextParts(rawName) {
  const full = String(rawName || "商品名未登録").normalize("NFKC").trim();
  const colors = ["ブロンズ", "シルバーグレー", "シルバーグレイ", "シルバー", "ゴールド", "アイボリー", "ベージュ", "オレンジ", "イエロー", "パープル", "グリーン", "ネイビー", "ブラウン", "ブラック", "ホワイト", "ピンク", "ブルー", "レッド", "茜", "翡翠", "葵", "白", "黒", "赤", "青", "緑", "紫", "黄", "金", "銀", "Pink", "Red", "Blue", "Green", "Yellow", "Purple", "White", "Black", "Silver", "Gold"];
  for (const color of colors) {
    const pattern = [...color].join("\\s*");
    const match = full.match(new RegExp("[\\s　:：/／・_-]*[（(]?" + pattern + "[）)]?\\s*$", "i"));
    if (match && match.index > 0) {
      const base = full.slice(0, match.index).trim();
      if (base) return {name:base.replace(/紙製(?=御み霊箱)/, "紙製\n"), color};
    }
  }
  // 色を推測できない場合も商品名の全文を保持する。
  return {name:full.replace(/紙製(?=御み霊箱)/, "紙製\n"), color:""};
}

function appendProductBarcode(grid, product, name) {
  if (!validEan13(product.barcode)) throw Error("商品バーコードが未登録です");
  if (product.price == null || !Number.isFinite(Number(product.price)) || Number(product.price) < 0) throw Error("商品の売価を登録してください：" + product.name);
  const cell = document.createElement("div");
  cell.className = "brother-product-label";
  const info = document.createElement("div"); info.className = "product-label-info";
  const label = document.createElement("div"); label.className = "product-label-name";
  const variant = productVariantFields(product);
  const textParts = variant.color ? {name:variant.name.replace(/紙製(?=御み霊箱)/,"紙製\n"),color:variant.color} : productLabelTextParts(name || product.name);
  label.textContent = textParts.name;
  label.title = name || product.name || "商品名未登録";
  const color = document.createElement("div"); color.className = "product-label-color";
  color.textContent = textParts.color;
  color.hidden = !textParts.color;
  if (!textParts.color) cell.classList.add("product-label-no-color");
  const price = document.createElement("div"); price.className = "product-label-price";
  price.textContent = "¥" + Number(product.price).toLocaleString("ja-JP");
  info.appendChild(label); info.appendChild(color); info.appendChild(price); cell.appendChild(info);
  const box = document.createElement("div"); box.className = "product-label-bars";
  box.dataset.barcode = product.barcode;
  renderProductBarcodeBox(box); cell.appendChild(box); grid.appendChild(cell);
}
function showProductLabelPreview(count) {
  productLabelPreviewCount = count;
  document.getElementById("productLabelSizeTools").hidden = false;
  document.getElementById("qrBulkOverlay").classList.add("show");
  return updateProductLabelSize();
}
async function renderProductLabels(requests) {
  const grid = document.getElementById("qrBulkGrid");
  if (productLabelsBusy) return;
  productLabelsBusy = true;
  document.getElementById("productLabelSizeSelect").disabled = true;
  document.getElementById("qrBulkPrintOkBtn").disabled = true;
  grid.replaceChildren();
  let ready = false;
  try {
    const ids = [...new Set(requests.map(r => r.id))];
    const products = new Map();
    for (const id of ids) products.set(id, await ensureProductBarcode(id));
    let total = 0;
    for (const request of requests) {
      const qty = inventoryQuantity(request.qty, "印刷枚数");
      for (let i = 0; i < qty; i++) appendProductBarcode(grid, products.get(request.id), request.name);
      total += qty;
    }
    if (!total) throw Error("印刷する商品シールがありません");
    grid.lastElementChild.classList.add("last-label");
    grid.className = "brother-label-list";
    document.getElementById("qrOverlay").classList.remove("show");
    ready = showProductLabelPreview(total);
  } catch (err) { grid.replaceChildren(); barcodeError(err); }
  finally { productLabelsBusy = false; document.getElementById("productLabelSizeSelect").disabled = false; document.getElementById("qrBulkPrintOkBtn").disabled = !ready; }
}
let productLabelsBusy = false;
function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
async function exportPosProducts() {
  const btn = document.getElementById("posCsvBtn"); btn.disabled = true;
  try {
    if (!allProducts.length) throw Error("出力する商品がありません");
    const rows = [["バーコード","商品コード","商品名","売価","単位"]];
    for (const id of allProducts.map(p => p.id)) {
      const p = await ensureProductBarcode(id);
      rows.push([p.barcode, p.code, p.name, p.price ?? "", p.unit]);
    }
    const blob = new Blob(["\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "POS商品マスタ_汎用.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("汎用CSVを出力しました。POSに合わせて列を対応付けてください");
  } catch (err) { barcodeError(err); }
  finally { btn.disabled = false; }
}

// 伝票の社内JANと未確定伝票の編集。商品JAN・個数検品JANとは台帳の用途を分ける。
let slipBarcodeIndex=new Map(),slipBarcodeJobs=new Map(),slipListDeferred=false,slipWedgeTimers=new Map();
let slipEditingId=null,slipEditingState=null,slipEditingRecord=null;
function rebuildSlipBarcodeIndex(){slipBarcodeIndex=new Map(allSlips.filter(s=>validEan13(s.slipBarcode||'')).map(s=>[s.slipBarcode,s.id]));}
function cacheSlipRecord(record){const old=allSlips.find(s=>s.id===record.id);if(old)Object.assign(old,record);else allSlips.unshift(record);if(validEan13(record.slipBarcode||''))slipBarcodeIndex.set(record.slipBarcode,record.id);return record;}
function ensureSlipBarcode(id){
  const cached=allSlips.find(s=>s.id===id);if(cached&&validEan13(cached.slipBarcode||'')){slipBarcodeIndex.set(cached.slipBarcode,id);return Promise.resolve(cached);}
  if(slipBarcodeJobs.has(id))return slipBarcodeJobs.get(id);
  const user=auth.currentUser;const job=(async()=>{
    if(!inventoryWritesAllowed())throw Error('現在は伝票番号を発行できません');
    const ref=db.collection(SLIPS_COLLECTION).doc(id),registry=db.collection(BARCODE_REGISTRY),counterRef=registry.doc('_slip_sequence');
    const record=await db.runTransaction(async tx=>{
      await requireNoActiveReset(tx);const doc=await tx.get(ref);if(!doc.exists)throw Error('伝票が見つかりません');const s=doc.data();
      if(validEan13(s.slipBarcode||''))return {...s,id};
      const counter=await tx.get(counterRef);let next=counter.exists?Number(counter.data().next):1;
      if(!Number.isSafeInteger(next)||next<1)throw Error('伝票バーコードの採番設定を確認してください');
      let code='';for(let attempt=0;attempt<100&&next<=9999999999;attempt++){
        const body='28'+String(next++).padStart(10,'0'),candidate=body+eanCheckDigit(body),used=await tx.get(registry.doc(candidate));
        if(!used.exists&&!allProducts.some(p=>p.barcode===candidate||(p.barcodeAliases||[]).includes(candidate))){code=candidate;break;}
      }
      if(!code)throw Error('伝票バーコードを発行できません。管理者に確認してください');
      tx.set(registry.doc(code),{kind:'slip',slipId:id,createdAt:stamp()});tx.set(counterRef,{next});tx.update(ref,{slipBarcode:code,slipBarcodeFormat:'EAN13'});
      return {...s,id,slipBarcode:code,slipBarcodeFormat:'EAN13'};
    });if(auth.currentUser!==user)throw Error('ログイン状態が変わりました');return cacheSlipRecord(record);
  })().finally(()=>{if(slipBarcodeJobs.get(id)===job)slipBarcodeJobs.delete(id);});slipBarcodeJobs.set(id,job);return job;
}
function drawSlipBarcode(host,s){
  host.replaceChildren();const svg=makeInspectionSvg(s.slipBarcode);svg.setAttribute('aria-label','伝票呼出用JAN '+s.slipBarcode);svg.setAttribute('width','39.78mm');svg.setAttribute('height','20.4mm');host.appendChild(svg);
  const label=document.createElement('small');label.className='slip-barcode-caption';label.textContent='伝票呼出用JAN（社内専用）';host.appendChild(label);
}
function renderSlipQr(host,id){
  host.dataset.slipId=id;const s=allSlips.find(s=>s.id===id);if(s&&validEan13(s.slipBarcode||'')){drawSlipBarcode(host,s);return;}
  host.textContent='伝票JANを準備中…';void ensureSlipBarcode(id).then(s=>{if(host.dataset.slipId===id&&(!host.id||host.id!=='slipQrBox'||openSlipId===id))drawSlipBarcode(host,s);}).catch(e=>{if(host.dataset.slipId===id)host.textContent=e.message||'伝票JANを準備できませんでした';});
}
function isSlipBarcodeCandidate(text){return /^28\d{11}$/.test(text)&&validEan13(text)&&(slipBarcodeIndex.has(text)||!resolveScannedProductId(text));}
async function openSlipBarcode(code){
  const user=auth.currentUser;if(!user)return;const request=++slipOpenRequest;
  try{
    let id=slipBarcodeIndex.get(code);
    if(!id){const registry=await db.collection(BARCODE_REGISTRY).doc(code).get();if(auth.currentUser!==user||request!==slipOpenRequest)return;if(!registry.exists||registry.data().kind!=='slip')throw Error('伝票呼出用JANが見つかりません');id=registry.data().slipId;if(typeof id!=='string'||!id||id.includes('/'))throw Error('伝票の関連付けを確認してください');slipBarcodeIndex.set(code,id);}
    if(auth.currentUser===user&&request===slipOpenRequest)await openScannedSlip(id);
  }catch(e){if(auth.currentUser===user&&request===slipOpenRequest)showToast(e.message||'伝票を開けません。通信状態を確認してください');}
}
function flushDeferredSlipList(){if(!slipListDeferred)return;slipListDeferred=false;if($w('tabSlips').style.display!=='none')renderSlipList(getActiveSlipFilter());}
function slipEditState(s){
  const normalize=v=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?normalizeObject(typeof v.toJSON==='function'?v.toJSON():v):v;
  const normalizeObject=v=>Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])]));
  const {id,createdAt,updatedAt,inspectionUpdatedAt,...content}=s;return JSON.stringify(normalize(content));
}
function slipCanEdit(s){return !!s&&s.status==='draft';}
function resetSlipEditMode(){
  slipEditingId=null;slipEditingState=null;slipEditingRecord=null;
  $w('slipCreateSaveBtn').textContent='伝票を作成する';$w('slipSourceNumber').readOnly=false;$w('saveDestinationMaster').disabled=false;$w('slipEditNotice').hidden=true;
}
async function openSlipEditor(id){
  if(!inventoryWritesAllowed())return;const user=auth.currentUser,fromDetail=openSlipId===id;
  try{
    const record=await ensureSlipBarcode(id);if(auth.currentUser!==user||fromDetail&&openSlipId!==id)return;if(!slipCanEdit(record))throw Error('確定済みの伝票は編集できません');
    closeSlipDetailModal();openSlipCreateModal(record.type);
    slipEditingId=id;slipEditingRecord=structuredClone(record);slipEditingState=slipEditState(record);
    currentSlipItems=record.items.map(i=>({...i}));
    const fields={slipPartner:record.partner,slipPartnerAddress:record.partnerAddress,slipPartnerTel:record.partnerTel,slipShipTo:record.shipTo,slipPostingDate:record.postingDate,slipTransactionType:record.transactionType,slipWarehouse:record.warehouse,slipOrderNo:record.orderNo||record.customerOrderNo,slipMemo:record.memo,slipSourceNumber:record.sourceSlipNumber||record.slipNumber,slipHandlingCode:record.handlingCode,slipTransactionName:record.transactionTypeName,slipDestinationCode:record.destinationCode,slipDeliveryDate:record.deliveryDate,slipDeliveryTime:record.deliveryTime};
    for(const [key,value] of Object.entries(fields))$w(key).value=value||'';
    clearTimeout(destinationLookupTimer);destinationLookupGeneration++;$w('saveDestinationMaster').checked=false;$w('saveDestinationMaster').disabled=true;
    $w('slipSourceNumber').readOnly=true;$w('slipCreateTitle').textContent='未確定の伝票を編集';$w('slipCreateSaveBtn').textContent='変更を保存';
    $w('slipEditNotice').hidden=false;$w('slipEditNotice').textContent='伝票番号・伝票JANは保持します。変更を保存すると検品結果をリセットします。保存後は指示書・検品シールを再印刷し、検品をやり直してください。在庫数は変わりません。出荷先台帳の内容は変更しません。';
    renderSlipItemsEditor();
  }catch(e){showToast(e.message||'伝票を編集できません');}
}
function appendSlipEditControls(row,item){
  if(!slipEditingId)return;const wrap=document.createElement('div');wrap.className='slip-edit-item-fields';
  for(const [key,label,type]of [['plannedQty','数量','number'],['unitPrice','単価','number'],['remark','摘要','text']]){const holder=document.createElement('label');holder.textContent=label;const input=document.createElement('input');input.type=type;input.value=String(item[key]??'');input.setAttribute('aria-label',(item.productName||'商品')+'の'+label);if(type==='number'){input.min=key==='plannedQty'?'1':'0';input.step=key==='plannedQty'?'1':'any';}input.addEventListener('input',()=>{item[key]=input.value;const summary=row.querySelector('.slip-item-price');if(summary)summary.textContent=`数量：${item.plannedQty}${item.unit||''}　単価：¥${Number(item.unitPrice||0).toLocaleString('ja-JP')}　金額：¥${(Number(item.unitPrice||0)*Number(item.plannedQty||0)).toLocaleString('ja-JP')}`;const note=row.querySelector('.slip-item-remark');if(note)note.textContent=item.remark?'摘要：'+item.remark:'';});holder.appendChild(input);wrap.appendChild(holder);}row.appendChild(wrap);
}
function collectSlipEdit(){
  const value=id=>$w(id).value.trim();
  if(!currentSlipItems.length)throw Error('商品を1件以上入力してください');
  const items=currentSlipItems.map(i=>{const qty=inventoryQuantity(i.plannedQty,'数量'),price=String(i.unitPrice??'').trim();if(!qty)throw Error('数量は1以上で入力してください');if(!/^\d+(\.\d+)?$/.test(price)||!Number.isFinite(Number(price))||Number(price)>1e12)throw Error('単価を0以上で入力してください');return {...i,plannedQty:qty,unitPrice:Number(price),remark:String(i.remark||''),checkedQty:0,checked:false};});
  if(new Set(items.map(i=>i.productId)).size!==items.length)throw Error('同じ商品は1行にまとめてください');
  const date=value('slipPostingDate'),delivery=value('slipDeliveryDate');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||delivery&&!/^\d{4}-\d{2}-\d{2}$/.test(delivery))throw Error('計上日・配達指定日を確認してください');
  return {items,partner:value('slipPartner'),partnerAddress:value('slipPartnerAddress'),partnerTel:value('slipPartnerTel'),shipTo:value('slipShipTo'),destinationCode:slipEditingRecord.type==='out'?normalizeDestinationCode(value('slipDestinationCode')):'',handlingCode:value('slipHandlingCode'),postingDate:date,transactionType:value('slipTransactionType'),transactionTypeName:value('slipTransactionName'),warehouse:value('slipWarehouse'),orderNo:value('slipOrderNo'),customerOrderNo:value('slipOrderNo'),memo:value('slipMemo'),deliveryDate:delivery,deliveryTime:value('slipDeliveryTime')};
}
async function commitSlipEdit(id,expected,changes){
  if(!inventoryWritesAllowed())throw Error('現在は更新できません');
  if(!Array.isArray(changes.items)||!changes.items.length||changes.items.length>300)throw Error('商品は1〜300行で入力してください');
  const items=changes.items.map(i=>{const qty=inventoryQuantity(i.plannedQty,'数量'),price=String(i.unitPrice??'').trim();if(!qty||typeof i.productId!=='string'||!i.productId||i.productId.includes('/'))throw Error('商品と数量を確認してください');if(!/^\d+(\.\d+)?$/.test(price)||!Number.isFinite(Number(price))||Number(price)>1e12)throw Error('単価を確認してください');return {productId:i.productId,productName:String(i.productName||''),code:String(i.code||''),unit:String(i.unit||'個'),plannedQty:qty,unitPrice:Number(price),remark:String(i.remark||''),checkedQty:0,checked:false};});
  if(new Set(items.map(i=>i.productId)).size!==items.length)throw Error('同じ商品は1行にまとめてください');
  const keys=['partner','partnerAddress','partnerTel','shipTo','destinationCode','handlingCode','postingDate','transactionType','transactionTypeName','warehouse','orderNo','customerOrderNo','memo','deliveryDate','deliveryTime'];
  changes={...Object.fromEntries(keys.map(k=>[k,String(changes[k]??'').trim()])),items};
  const ref=db.collection(SLIPS_COLLECTION).doc(id);
  const record=await db.runTransaction(async tx=>{
    await requireNoActiveReset(tx);const doc=await tx.get(ref);if(!doc.exists)throw Error('伝票が削除されています');const s=doc.data();
    if(!slipCanEdit(s))throw Error('この伝票は確定済みのため編集できません');if(slipEditState({...s,id})!==expected)throw Error('編集中に伝票が更新されました。開き直して確認してください');
    const products=await Promise.all(changes.items.map(i=>tx.get(db.collection(COLLECTION).doc(i.productId))));if(products.some(p=>!p.exists))throw Error('削除された商品があります。商品を選び直してください');
    const items=changes.items.map((i,n)=>{const p=products[n].data();return {...i,productName:p.name||i.productName,code:p.code||'',unit:p.unit||'個',checkedQty:0,checked:false};});
    if(s.type==='out')inspectionPlan(items,products.map(p=>shippingPaperBox(p.data())));
    const oldUnits=s.inspectionUnits||[],reads=await Promise.all(oldUnits.map(u=>tx.get(db.collection(BARCODE_REGISTRY).doc(u.code))));
    for(let n=0;n<reads.length;n++)if(reads[n].exists){const u=reads[n].data();if(u.kind!=='inspection'||u.slipId!==id)throw Error('検品番号台帳の関連付けを確認してください');}
    const result={...s,...changes,items,revision:Number(s.revision||0)+1,updatedAt:stamp(),updatedBy:currentStaffName};
    for(const key of ['inspectionVersion','inspectionRequired','inspectionPlan','inspectionUnits','inspectionUpdatedAt'])delete result[key];
    reads.forEach((doc,n)=>{if(doc.exists)tx.update(db.collection(BARCODE_REGISTRY).doc(oldUnits[n].code),{void:true,used:true,voidedAt:stamp()});});
    tx.set(ref,result);return {...result,id};
  });return cacheSlipRecord(record);
}
async function saveSlipEdit(){
  const button=$w('slipCreateSaveBtn');if(!slipEditingId||button.disabled||!inventoryWritesAllowed())return;
  let changes;try{changes=collectSlipEdit();}catch(e){return showToast(e.message);}
  if(!confirm('伝票の変更を保存します。検品結果はリセットされます。旧指示書・検品シールは使用せず、再印刷して検品し直してください。よろしいですか？'))return;
  button.disabled=true;const id=slipEditingId;
  try{await commitSlipEdit(id,slipEditingState,changes);closeSlipCreateModal();resetSlipEditMode();openSlipDetailModal(id);showToast('伝票を更新しました。再印刷して検品し直してください。在庫数は変わりません。');}
  catch(e){showToast(e.message||'保存できません。伝票を開き直して確認してください');}finally{button.disabled=false;}
}
function initSlipUpgrade(){
  $w('slipDetailEditBtn').addEventListener('click',()=>void openSlipEditor(openSlipId));
  for(const id of ['scannerInput','scannerInputSlips']){const input=$w(id);input.addEventListener('input',()=>{clearTimeout(slipWedgeTimers.get(input));const text=input.value.trim();if(isSlipBarcodeCandidate(text))slipWedgeTimers.set(input,setTimeout(()=>{slipWedgeTimers.delete(input);if(input.value.trim()===text)handleScannerWedgeInput(input,'global');},50));});}

  auth.onAuthStateChanged(()=>{slipBarcodeIndex.clear();slipBarcodeJobs.clear();resetSlipEditMode();});
}

init();
window.KOBUNSHA_APP_READY = true;




