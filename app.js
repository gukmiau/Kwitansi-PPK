// app.js - logika tampilan. Semua aturan akses tetap diperiksa ulang oleh server.
'use strict';

const LABEL = { BELUM: 'Belum Dicek', SETUJU: 'Disetujui', KLARIFIKASI: 'Perlu Klarifikasi' };
const JUDUL = { dashboard: 'Dashboard', scan: 'Scan Invoice', antrean: 'Antrean PPK', riwayat: 'Riwayat' };
const S = {
  token: null, user: null, akun: [], bidang: [], modeAI: true, trx: [], tab: 'dashboard',
  periode: 'semua', dari: '', sampai: '', fStatus: '', cari: '', rDari: '', rSampai: '',
  rStatus: '', antrean: 'BELUM', form: null, detail: null, sibuk: 0
};

const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = n => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID');
const hariIni = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const tglIndo = s => /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00Z').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : s;
const jumlah = a => a.reduce((x, t) => x + t.total, 0);
const unik = a => [...new Set(a)];
const bisaInput = () => !!S.user && (S.user.peran === 'PENGINPUT' || S.user.peran === 'ADMIN');
const bisaPPK = () => !!S.user && (S.user.peran === 'PPK' || S.user.peran === 'ADMIN');
const NAMA_PERAN = { PENGINPUT: 'Penginput', PPK: 'PPK', ADMIN: 'Admin (Penginput & PPK)' };
const urlAman = u => /^https:\/\/(drive|docs)\.google\.com\//.test(u) ? u : '';

function toast(pesan, gagal) {
  const d = document.createElement('div');
  d.textContent = pesan;
  if (gagal) d.className = 'gagal';
  $('#toast').appendChild(d);
  setTimeout(() => d.remove(), gagal ? 7000 : 4000);
}

let pewaktuMuat;
function memuat(pesan) {
  clearInterval(pewaktuMuat);
  $('#memuat').hidden = !pesan;
  if (!pesan) return;
  const daftar = [].concat(pesan);
  let i = 0;
  $('#teksMemuat').textContent = daftar[0];
  pewaktuMuat = setInterval(() => { $('#teksMemuat').textContent = daftar[++i % daftar.length]; }, 2500);
}

// ---------- Komunikasi dengan server ----------
async function api(aksi, data) {
  let j;
  const batal = new AbortController();
  const batas = setTimeout(() => batal.abort(), 90000);
  try {
    // Content-Type text/plain agar tidak memicu "preflight" yang tidak didukung Apps Script.
    const r = await fetch(window.KONFIG.API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ aksi, data, token: S.token }), signal: batal.signal
    });
    j = await r.json();
  } catch (e) {
    throw Object.assign(new Error('Tidak dapat menghubungi server. Periksa internet, lalu coba lagi.'), { kode: 'JARINGAN' });
  } finally {
    clearTimeout(batas);
  }
  if (!j.ok) {
    if (j.kode === 'AUTH' || j.kode === 'TOLAK') mintaLogin(j.pesan, j.kode === 'TOLAK');
    throw Object.assign(new Error(j.pesan), { kode: j.kode });
  }
  return j.data;
}

// ---------- Login ----------
window.siapLogin = function () {
  google.accounts.id.initialize({
    client_id: window.KONFIG.CLIENT_ID, auto_select: true,
    callback: r => { S.token = r.credential; simpanSesi(r.credential); masuk(); }
  });
  google.accounts.id.renderButton($('#tombolGoogle'), { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: 'id' });
  const t = bacaSesi();
  if (t) { S.token = t; masuk(); } else google.accounts.id.prompt();
};
function simpanSesi(t) { try { sessionStorage.setItem('token', t); } catch (e) {} }
function bacaSesi() { try { return sessionStorage.getItem('token'); } catch (e) { return null; } }

/** Menampilkan layar login TANPA menghapus isian form yang sedang dikerjakan. */
function mintaLogin(pesan, hapus) {
  S.token = null;
  try { sessionStorage.removeItem('token'); } catch (e) {}
  if (hapus) { S.user = null; S.trx = []; S.form = null; tutupDetail(); $('#layar').innerHTML = ''; }
  $('#aplikasi').hidden = true;
  $('#detail').style.display = 'none';
  $('#layarLogin').hidden = false;
  $('#pesanLogin').textContent = pesan || '';
  if (window.google) google.accounts.id.disableAutoSelect();
}

async function masuk() {
  memuat('Memuat data…');
  try {
    const d = await api('init');
    const lanjut = S.user && S.user.email === d.user.email;
    Object.assign(S, { user: d.user, akun: d.akun, bidang: d.bidang, modeAI: d.modeAI, trx: d.transaksi });
    if (!lanjut) { S.form = null; tutupDetail(); S.tab = 'dashboard'; }
    $('#layarLogin').hidden = true;
    $('#aplikasi').hidden = false;
    $('#detail').style.display = '';
    $('#infoUser').textContent = d.user.nama + ' · ' + (NAMA_PERAN[d.user.peran] || d.user.peran);
    $('#navScan').hidden = !bisaInput();
    tandaiSinkron();
    // Setelah login ulang, form yang sedang diisi tidak digambar ulang.
    if (lanjut && S.tab === 'scan') perbaruiLencana(); else gambar();
  } catch (e) {
    $('#pesanLogin').textContent = e.message;
  } finally { memuat(); }
}

function tandaiSinkron() {
  $('#sinkron').textContent = 'Diperbarui ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Makassar', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WITA';
}

let sedangSegar = false;
async function segarkan(manual) {
  if (!S.token || !S.user || sedangSegar || (S.sibuk && !manual)) return;
  sedangSegar = true;
  try {
    const d = await api('daftar');
    const berubah = JSON.stringify(d.transaksi) !== JSON.stringify(S.trx);
    S.trx = d.transaksi;
    tandaiSinkron();
    if (berubah) {
      const a = document.activeElement;
      if (S.tab !== 'scan' && !(a && /INPUT|SELECT/.test(a.tagName))) gambar(); else perbaruiLencana();
      periksaDetailBasi();
    }
    if (manual) toast('Data sudah terbaru.');
  } catch (e) {
    $('#sinkron').textContent = 'Gagal memperbarui: ' + e.message;
    if (manual) toast(e.message, true);
  } finally { sedangSegar = false; }
}

// ---------- Tampilan umum ----------
function gambar() {
  $('#judulLayar').textContent = JUDUL[S.tab];
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('aktif', b.dataset.tab === S.tab));
  perbaruiLencana();
  ({ dashboard: layarDashboard, scan: layarScan, antrean: layarAntrean, riwayat: layarRiwayat })[S.tab]();
}
function perbaruiLencana() {
  const n = S.trx.filter(t => t.status === 'BELUM').length;
  $('#lencana').hidden = !n;
  $('#lencana').textContent = n;
}
function akunDari(t) {
  const m = t.mak.match(/\.(\d{6})-(.*)$/);
  return m ? m[1] + ' ' + m[2] : 'Belum ada akun';
}
function kartu(t) {
  return `<button type="button" class="item kaca" data-id="${esc(t.id)}">
    <div class="atas"><strong>${esc(t.toko)}</strong><span class="nominal">${rp(t.total)}</span></div>
    <p>${esc(t.item)}</p><p>${esc(tglIndo(t.tanggal))} · ${esc(t.rincian || akunDari(t))}</p>
    <span class="badge ${t.status}">${LABEL[t.status]}</span></button>`;
}
function daftarKartu(a, kosong) { return a.length ? a.map(kartu).join('') : `<p class="kosong">${esc(kosong)}</p>`; }
function opsi(daftar, pilih) {
  return daftar.map(([v, l]) => `<option value="${esc(v)}"${v === pilih ? ' selected' : ''}>${esc(l)}</option>`).join('');
}
const opsiStatus = p => opsi([['', 'Semua status'], ...Object.entries(LABEL)], p);
const urutBaru = a => [...a].sort((x, y) => y.tanggal.localeCompare(x.tanggal));

// ---------- Dashboard ----------
function rentang() {
  const h = hariIni();
  if (S.periode === 'hari') return [h, h];
  if (S.periode === 'minggu') { // Senin sampai Minggu
    const d = new Date(h + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
    const awal = d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 6);
    return [awal, d.toISOString().slice(0, 10)];
  }
  if (S.periode === 'bulan') return [h.slice(0, 7) + '-01', h.slice(0, 7) + '-31'];
  if (S.periode === 'custom') return [S.dari, S.sampai];
  return ['', ''];
}
const dalam = (t, a, b) => (!a || t.tanggal >= a) && (!b || t.tanggal <= b);

function layarDashboard() {
  const [a, b] = rentang();
  const periode = S.trx.filter(t => dalam(t, a, b));
  const data = periode.filter(t => !S.fStatus || t.status === S.fStatus);
  const per = s => data.filter(t => t.status === s);
  const angka = (kelas, label, arr) => `<div class="angka kaca ${kelas}"><small>${label} (${arr.length})</small><strong>${rp(jumlah(arr))}</strong></div>`;
  const grup = {};
  data.forEach(t => { grup[akunDari(t)] = (grup[akunDari(t)] || 0) + t.total; });
  const kat = Object.entries(grup).sort((x, y) => y[1] - x[1]);
  const maks = kat.length ? kat[0][1] : 1;
  // Rasio selalu dihitung dari seluruh status pada periode terpilih.
  const ok = periode.filter(t => t.status === 'SETUJU').length;
  const klar = periode.filter(t => t.status === 'KLARIFIKASI').length;
  const periksa = ok + klar;
  $('#layar').innerHTML = `
    <div class="chips">${[['semua', 'Semua'], ['hari', 'Hari ini'], ['minggu', 'Minggu ini'], ['bulan', 'Bulan ini'], ['custom', 'Pilih tanggal']]
      .map(([k, l]) => `<button type="button" data-periode="${k}" class="${S.periode === k ? 'aktif' : ''}">${l}</button>`).join('')}</div>
    ${S.periode === 'custom' ? `<div class="baris"><label>Dari<input type="date" data-s="dari" value="${esc(S.dari)}"></label><label>Sampai<input type="date" data-s="sampai" value="${esc(S.sampai)}"></label></div>` : ''}
    <select data-s="fStatus" aria-label="Filter status">${opsiStatus(S.fStatus)}</select>
    <div class="grid-ringkas">${angka('', 'Total transaksi', data)}${angka('SETUJU', 'Disetujui (Siap Klaim)', per('SETUJU'))}${angka('BELUM', 'Menunggu Verifikasi', per('BELUM'))}${angka('KLARIFIKASI', 'Perlu Klarifikasi', per('KLARIFIKASI'))}</div>
    <section class="panel kaca"><h2>Belanja per akun</h2>${kat.length ? kat.map(([n, v]) =>
      `<div class="batang"><div class="atas"><span>${esc(n)}</span><b>${rp(v)}</b></div><div class="lintasan"><i style="width:${Math.max(2, v / maks * 100)}%"></i></div></div>`).join('') : '<p class="kosong">Belum ada data.</p>'}</section>
    <section class="panel kaca"><h2>Hasil pemeriksaan PPK</h2>
      <div class="lintasan" role="img" aria-label="${ok} disetujui, ${klar} perlu klarifikasi"><i style="width:${periksa ? ok / periksa * 100 : 0}%;background:#16a34a"></i><i style="width:${periksa ? klar / periksa * 100 : 0}%;background:#f97316"></i></div>
      <p>${periksa ? `<b>${Math.round(ok / periksa * 100)}% disetujui</b>: ${ok} disetujui, ${klar} perlu klarifikasi.` : 'Belum ada yang diperiksa.'}</p></section>
    <h2>5 nominal terbesar</h2>${daftarKartu([...data].sort((x, y) => y.total - x.total).slice(0, 5), 'Tidak ada transaksi pada filter ini.')}`;
}

// ---------- Antrean & Riwayat ----------
function layarAntrean() {
  const a = S.trx.filter(t => t.status === S.antrean).sort((x, y) => x.tanggal.localeCompare(y.tanggal));
  $('#layar').innerHTML = `<div class="chips">${['BELUM', 'KLARIFIKASI'].map(s =>
    `<button type="button" data-antrean="${s}" class="${S.antrean === s ? 'aktif' : ''}">${LABEL[s]} (${S.trx.filter(t => t.status === s).length})</button>`).join('')}</div>
    ${daftarKartu(a, 'Antrean kosong.')}`;
}
function hasilRiwayat() {
  const q = S.cari.toLowerCase();
  const a = S.trx.filter(t => (!q || (t.toko + ' ' + t.item + ' ' + t.rincian).toLowerCase().includes(q)) &&
    (!S.rStatus || t.status === S.rStatus) && dalam(t, S.rDari, S.rSampai));
  $('#hasil').innerHTML = `<p class="sinkron">${a.length} transaksi · ${rp(jumlah(a))}</p>` + daftarKartu(urutBaru(a), 'Tidak ditemukan.');
}
function layarRiwayat() {
  $('#layar').innerHTML = `<input type="search" data-s="cari" placeholder="Cari nama toko atau barang" aria-label="Cari" value="${esc(S.cari)}">
    <select data-s="rStatus" aria-label="Filter status">${opsiStatus(S.rStatus)}</select>
    <div class="baris"><label>Dari<input type="date" data-s="rDari" value="${esc(S.rDari)}"></label><label>Sampai<input type="date" data-s="rSampai" value="${esc(S.rSampai)}"></label></div>
    <div id="hasil" style="display:grid;gap:12px"></div>`;
  hasilRiwayat();
}

// ---------- Scan & form ----------
function formBaru() {
  return { tahap: 'pilih', id: '', versi: '', requestId: crypto.randomUUID(), foto: null, fotoLama: false,
    v: { tanggal: hariIni(), noRef: '', toko: '', item: '', total: '', volume: '1', satuan: 'paket', jenisPajak: 'Tidak Ada', pajak: '0', akun: '', rincian: '', mak: '', bidang: '', ketBayar: '' } };
}
function layarScan() {
  if (!bisaInput()) { $('#layar').innerHTML = '<p class="kosong">Scan hanya untuk penginput.</p>'; return; }
  if (!S.form) S.form = formBaru();
  const f = S.form;
  const gbr = f.foto ? `<img class="pratinjau" src="${f.foto.url}" alt="Pratinjau invoice">` : '';
  const input = `<label class="tombol primer">📷 Ambil Foto<input class="berkas" type="file" accept="image/*" capture="environment" data-foto></label>
    <label class="tombol garis">🖼 Pilih dari Galeri<input class="berkas" type="file" accept="image/*" data-foto></label>`;
  if (f.tahap === 'pilih') {
    $('#layar').innerHTML = `<section class="panel kaca"><h2>Foto bukti pembayaran</h2><p>Pastikan seluruh struk terlihat, terang, dan tidak buram.</p>${input}</section>`;
    return;
  }
  if (f.tahap === 'pratinjau') {
    $('#layar').innerHTML = `${gbr}
      ${S.modeAI ? `<p class="info"><b>Perhatian:</b> AI memakai layanan gratis. Google dapat memakai kiriman dan peninjau manusia dapat melihatnya. Jangan kirim dokumen yang memuat data pribadi, rahasia, atau sensitif. Gunakan isi manual.</p>
      <button type="button" class="tombol primer" data-aksi="baca">✨ Baca Otomatis dengan AI</button>` : ''}
      <button type="button" class="tombol garis" data-aksi="manual">Isi Manual (tanpa AI)</button>${input}`;
    return;
  }
  const v = f.v;
  const isian = (n, l, tambahan = '') => `<label>${l}<input name="${n}" value="${esc(v[n])}" ${tambahan}></label>`;
  $('#layar').innerHTML = `${gbr}
    ${f.id ? `<p class="info">Mengoreksi transaksi. ${f.fotoLama && !f.foto ? 'Foto lama tetap dipakai bila tidak diganti.' : ''}</p>` : '<p class="info">Cocokkan semua isian dengan foto sebelum menyimpan.</p>'}
    <details><summary>Ganti foto</summary><div>${input}</div></details>
    <form id="formTrx" class="panel kaca" novalidate>
      ${isian('toko', 'Nama Toko / Penyedia *')}
      <label>Rincian Barang / Jasa *<textarea name="item" rows="3">${esc(v.item)}</textarea></label>
      ${isian('total', 'Total Dibayar (Rp) *', 'inputmode="numeric" placeholder="0"')}
      ${isian('tanggal', 'Tanggal Transaksi *', 'type="date"')}
      <label>Akun Belanja *<select name="akun"></select></label>
      <label>Rincian Akun *<select name="rincian"></select></label>
      <label>Kegiatan / MAK *<select name="mak"></select></label>
      <p id="infoMak" class="info" hidden></p>
      <details><summary>Data tambahan (opsional)</summary><div>
        ${isian('noRef', 'Nomor Referensi Bon')}
        <div class="baris">${isian('volume', 'Volume', 'inputmode="decimal"')}${isian('satuan', 'Satuan')}</div>
        <div class="baris"><label>Jenis Pajak<select name="jenisPajak">${opsi(['Tidak Ada', 'PPN', 'PPh 21', 'PPh 22', 'PPh 23', 'PPN + PPh'].map(x => [x, x]), v.jenisPajak)}</select></label>${isian('pajak', 'Nilai Pajak (Rp)', 'inputmode="numeric"')}</div>
        <label>Bidang / Bagian<select name="bidang">${opsi([['', '-'], ...unik([v.bidang, ...S.bidang].filter(Boolean)).map(x => [x, x])], v.bidang)}</select></label>
        ${isian('ketBayar', 'Keterangan Pembayaran')}
      </div></details>
      <button class="tombol primer" type="submit">${f.id ? 'Simpan Koreksi' : 'Simpan Transaksi'}</button>
      <button type="button" class="tombol garis" data-aksi="batal">Batal</button>
    </form>`;
  isiPilihanAkun();
  rapikanRupiah($('[name=total]'));
}

/** Pilihan bertingkat: Akun -> Rincian -> Kegiatan/MAK. */
function isiPilihanAkun() {
  const v = S.form.v, el = n => $(`#formTrx [name=${n}]`);
  const akun = unik(S.akun.map(a => a.akun)).sort();
  el('akun').innerHTML = opsi([['', 'Pilih akun'], ...akun.map(k => [k, k + ' ' + S.akun.find(a => a.akun === k).uraian])], v.akun);
  const rincian = unik(S.akun.filter(a => a.akun === v.akun).flatMap(a => a.rincian));
  if (!rincian.includes(v.rincian)) v.rincian = rincian.length === 1 ? rincian[0] : '';
  el('rincian').innerHTML = opsi([['', 'Pilih rincian'], ...rincian.map(x => [x, x])], v.rincian);
  const cocok = S.akun.filter(a => a.akun === v.akun && a.rincian.includes(v.rincian));
  if (!cocok.some(a => a.mak === v.mak)) v.mak = cocok.length === 1 ? cocok[0].mak : '';
  el('mak').innerHTML = opsi([['', 'Pilih kegiatan'], ...cocok.map(a => [a.mak, `${a.kegiatan} (${a.kode.replace(/^015\.09\./, '').replace(/\.\d{6}$/, '')})`])], v.mak);
  const p = S.akun.find(a => a.mak === v.mak);
  $('#infoMak').hidden = !p;
  if (p) $('#infoMak').textContent = p.mak + ' · Sumber dana ' + p.sumber + (p.acuan ? ' · Acuan RKA: ' + p.acuan : '');
}
function rapikanRupiah(el) {
  const angka = el.value.replace(/\D/g, '');
  el.value = angka ? Number(angka).toLocaleString('id-ID') : '';
  S.form.v.total = angka;
}

/** Memperkecil foto (sisi terpanjang 1600 px) agar cepat diunggah. */
async function kecilkan(berkas) {
  const url = URL.createObjectURL(berkas);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const skala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * skala);
    c.height = Math.round(img.naturalHeight * skala);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', 0.82);
    return { url: data, base64: data.split(',')[1] };
  } finally { URL.revokeObjectURL(url); }
}

async function bacaAI() {
  const f = S.form;
  S.sibuk++;
  memuat(['Membaca detail toko, barang, dan nominal…', 'Mencocokkan akun belanja…', 'Sebentar lagi…']);
  try {
    const h = await api('scan', { foto: { base64: f.foto.base64 } });
    Object.assign(f.v, { toko: h.toko || '', item: h.item || '', noRef: h.noRef || '',
      total: h.total > 0 ? String(Math.round(h.total)) : '', akun: h.akun || '', rincian: h.rincian || '', mak: '' });
    const terbaca = /^\d{4}-\d{2}-\d{2}$/.test(h.tanggal);
    f.v.tanggal = terbaca ? h.tanggal : hariIni();
    f.tahap = 'form';
    gambar();
    toast('Foto terbaca. Periksa hasilnya sebelum menyimpan.' + (terbaca ? '' : ' Tanggal tidak terbaca, diisi hari ini.'));
  } catch (e) {
    toast('Scan gagal: ' + e.message, true);
  } finally { S.sibuk--; memuat(); }
}

async function simpan(abaikanDuplikat) {
  const f = S.form, v = f.v;
  const kurang = [];
  if (!f.foto && !f.fotoLama) kurang.push('foto invoice');
  if (!v.toko.trim()) kurang.push('nama toko');
  if (!v.item.trim()) kurang.push('rincian barang/jasa');
  if (!(Number(v.total) > 0)) kurang.push('total lebih dari 0');
  if (!v.tanggal) kurang.push('tanggal');
  if (!v.mak || !v.rincian) kurang.push('akun, rincian, dan kegiatan');
  if (kurang.length) return toast('Lengkapi: ' + kurang.join(', ') + '.', true);
  S.sibuk++;
  memuat('Menyimpan foto ke Drive dan data ke Sheets…');
  try {
    const d = await api('simpan', Object.assign({}, v, {
      volume: Number(String(v.volume).replace(',', '.')) || 0, pajak: Number(String(v.pajak).replace(/\D/g, '')),
      total: Number(v.total), id: f.id, versi: f.versi, requestId: f.requestId, abaikanDuplikat,
      foto: f.foto ? { base64: f.foto.base64 } : null
    }));
    ganti(d.transaksi);
    S.form = null;
    S.tab = 'riwayat';
    gambar();
    toast('Tersimpan. Status: Menunggu Verifikasi PPK.');
  } catch (e) {
    if (e.kode === 'DUPLIKAT') {
      memuat();
      if (confirm(e.message + '\n\nTetap simpan?')) { await simpan(true); }
    } else toast('Gagal menyimpan: ' + e.message, true);
  } finally { S.sibuk--; memuat(); }
}
function ganti(t) {
  const i = S.trx.findIndex(x => x.id === t.id);
  if (i < 0) S.trx.push(t); else S.trx[i] = t;
}

// ---------- Detail & verifikasi ----------
function bukaDetail(id) {
  const t = S.trx.find(x => x.id === id);
  if (!t) return;
  S.detail = Object.assign({}, t); // salinan: inilah versi yang dilihat PPK
  const m = S.akun.find(a => a.mak === t.mak);
  const baris = [['Nama Toko / Penyedia', t.toko], ['Rincian Barang / Jasa', t.item], ['Total', rp(t.total)], ['Tanggal', tglIndo(t.tanggal)],
    ['Akun', akunDari(t)], ['Rincian Akun', t.rincian], ['Kegiatan', m && m.kegiatan], ['Kode & Uraian MAK', t.mak], ['Acuan harga RKA', m && m.acuan],
    ['Volume', t.volume ? t.volume + ' ' + t.satuan : ''], ['Pajak', t.pajak ? t.jenisPajak + ' ' + rp(t.pajak) : ''], ['Nomor Bon', t.noRef],
    ['Bidang', t.bidang], ['Keterangan Pembayaran', t.ketBayar], ['Diinput oleh', [t.penginput, t.waktuInput].filter(Boolean).join(' · ')],
    ['Diverifikasi oleh', [t.verifikator, t.waktuVerif].filter(Boolean).join(' · ')], ['Catatan PPK', t.catatan]];
  let aksi = '';
  if (bisaPPK()) {
    aksi = `<label>Catatan PPK (wajib untuk Perlu Klarifikasi)<textarea id="catatanPPK" rows="3">${esc(t.catatan)}</textarea></label>
      ${t.status !== 'SETUJU' ? '<button type="button" class="tombol hijau" data-putus="SETUJU">✓ Setujui (Dapat Diklaim)</button>' : ''}
      <button type="button" class="tombol oranye" data-putus="KLARIFIKASI">${t.status === 'SETUJU' ? 'Batalkan Persetujuan → Perlu Klarifikasi' : '? Perlu Klarifikasi'}</button>`;
  }
  if (bisaInput() && t.status !== 'SETUJU') aksi += '<button type="button" class="tombol primer" data-aksi="koreksi">Koreksi Data</button>';
  else if (!bisaPPK() && t.status === 'SETUJU') aksi = '<p class="info">🔒 Sudah disetujui PPK dan terkunci.</p>';
  $('#detail').innerHTML = `<div class="isi-detail">
    <button type="button" class="tombol garis" data-aksi="tutup">← Kembali</button>
    <p id="basi" class="info" hidden>Data ini baru saja berubah. <button type="button" data-aksi="muatDetail"><u>Muat versi terbaru</u></button></p>
    <div class="sisi">
      <div class="panel kaca"><div id="wadahFoto"><p class="kosong">${t.foto ? 'Memuat foto…' : 'Belum ada foto bukti.'}</p></div>
        ${urlAman(t.foto) ? `<a class="tombol garis" href="${esc(urlAman(t.foto))}" target="_blank" rel="noopener">Buka Foto di Drive ↗</a>` : ''}</div>
      <div class="panel kaca"><span class="badge ${t.status}">${LABEL[t.status]}</span><dl>${baris.filter(b => b[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${aksi}</div>
    </div></div>`;
  $('#detail').hidden = false;
  $('#detail').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  S.detail.fotoTampil = false;
  if (t.foto) muatFoto(S.detail);
}
async function muatFoto(d) {
  try {
    const f = await api('foto', { id: d.id });
    if (S.detail !== d) return;
    $('#wadahFoto').innerHTML = `<img class="pratinjau" alt="Foto asli invoice" src="data:${esc(f.mime)};base64,${f.base64}">`;
    d.fotoTampil = true;
  } catch (e) {
    if (S.detail === d) $('#wadahFoto').innerHTML = `<p class="kosong">Foto gagal dimuat: ${esc(e.message)}</p>`;
  }
}
function periksaDetailBasi() {
  if (!S.detail) return;
  const t = S.trx.find(x => x.id === S.detail.id);
  if ((!t || t.versi !== S.detail.versi) && $('#basi')) $('#basi').hidden = false;
}
function tutupDetail() { S.detail = null; $('#detail').hidden = true; document.body.style.overflow = ''; }

async function putuskan(status) {
  const d = S.detail, catatan = $('#catatanPPK').value.trim();
  if (status === 'KLARIFIKASI' && !catatan) return toast('Isi Catatan PPK terlebih dahulu.', true);
  if (status === 'SETUJU' && !d.fotoTampil) return toast('Tunggu sampai foto bukti tampil sebelum menyetujui.', true);
  if (!confirm(`${status === 'SETUJU' ? 'SETUJUI' : 'Tandai PERLU KLARIFIKASI untuk'} transaksi ${d.toko} sebesar ${rp(d.total)}?`)) return;
  S.sibuk++;
  memuat('Menyimpan keputusan PPK…');
  try {
    const h = await api('verifikasi', { id: d.id, versi: d.versi, status, catatan });
    ganti(h.transaksi);
    tutupDetail();
    gambar();
    toast('Keputusan tersimpan: ' + LABEL[status] + '.');
  } catch (e) {
    toast('Gagal: ' + e.message, true);
    if (e.kode === 'BERUBAH') { await segarkan(true); periksaDetailBasi(); }
  } finally { S.sibuk--; memuat(); }
}

function koreksi() {
  const t = S.detail, m = t.mak.match(/\.(\d{6})-/);
  const f = formBaru();
  Object.assign(f, { tahap: 'form', id: t.id, versi: t.versi, fotoLama: !!t.foto });
  Object.keys(f.v).forEach(k => { if (t[k] !== undefined) f.v[k] = String(t[k]); });
  f.v.akun = m ? m[1] : '';
  S.form = f;
  S.tab = 'scan';
  tutupDetail();
  gambar();
}

// ---------- Event ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button, img.pratinjau');
  if (!b) return;
  const d = b.dataset;
  if (b.matches('img.pratinjau')) { $('#zoom img').src = b.src; $('#zoom').hidden = false; }
  else if (b.closest('#zoom')) $('#zoom').hidden = true;
  else if (d.tab) { S.tab = d.tab; gambar(); window.scrollTo(0, 0); }
  else if (d.periode) { S.periode = d.periode; gambar(); }
  else if (d.antrean) { S.antrean = d.antrean; gambar(); }
  else if (d.id) bukaDetail(d.id);
  else if (d.putus) putuskan(d.putus);
  else if (d.aksi === 'tutup') { tutupDetail(); gambar(); }
  else if (d.aksi === 'muatDetail') bukaDetail(S.detail.id);
  else if (d.aksi === 'koreksi') koreksi();
  else if (d.aksi === 'baca') bacaAI();
  else if (d.aksi === 'manual') { S.form.tahap = 'form'; gambar(); }
  else if (d.aksi === 'batal') { if (confirm('Buang isian ini?')) { S.form = null; gambar(); } }
  else if (b.id === 'btnSegar') segarkan(true);
  else if (b.id === 'btnKeluar') mintaLogin('', true);
});

document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.s === 'cari') { S.cari = el.value; hasilRiwayat(); }
  else if (el.closest('#formTrx') && el.name) {
    if (el.name === 'total') rapikanRupiah(el); else S.form.v[el.name] = el.value;
  }
});

document.addEventListener('change', async e => {
  const el = e.target;
  if (el.hasAttribute('data-foto') && el.files[0]) {
    try {
      const foto = await kecilkan(el.files[0]);
      // Foto diganti pada form yang sudah terisi: isian dipertahankan, minta dicek ulang.
      S.form.foto = foto;
      if (S.form.tahap !== 'form') S.form.tahap = 'pratinjau';
      gambar();
    } catch (err) { toast('Foto tidak bisa dibuka. Gunakan format JPG atau PNG.', true); }
  } else if (el.dataset.s && el.dataset.s !== 'cari') {
    S[el.dataset.s] = el.value;
    if (S.tab === 'riwayat') hasilRiwayat(); else gambar();
  } else if (el.closest('#formTrx') && ['akun', 'rincian', 'mak'].includes(el.name)) {
    S.form.v[el.name] = el.value;
    isiPilihanAkun();
  }
});

document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'formTrx' && !S.sibuk) simpan(false); });

// Pembaruan berkala (hampir real-time).
setInterval(() => { if (document.visibilityState === 'visible') segarkan(false); }, 30000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') segarkan(false); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
