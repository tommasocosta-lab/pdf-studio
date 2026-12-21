# PDF Studio — v0.2.0 beta

Applicazione web indipendente, gratuita, in italiano, per lavorare su PDF nel browser. Progetto di Tommaso Costa; migrazione dal prototipo v0.1 del Bayes Factor Lab. Nessun servizio di elaborazione esterno, account o caricamento di documenti.

## Utilizzo

- **Apri PDF** oppure trascina un file nella zona del documento. La navigazione dispone di miniature, numero di pagina, zoom e adattamento alla larghezza.
- **Cerca**: digita una parola o una frase; usa le frecce per visitare le occorrenze. Le corrispondenze sono evidenziate nella pagina.
- **Seleziona**: seleziona e copia il testo con le scorciatoie normali del browser. Seleziona un testo e premi **Evidenzia** o **Sottolinea**; in alternativa attiva lo strumento e trascina sul testo. **Area** consente di evidenziare un rettangolo.
- **Commento**: fai clic nel punto desiderato, scrivi e applica. I commenti sono annotazioni PDF native e appaiono nel pannello laterale. **Testo** aggiunge testo libero.
- **Compila modulo**: apre i campi AcroForm supportati in una finestra di compilazione.
- **Disegna firma** o **Importa firma** (PNG/JPG); per inserirla, trascina un rettangolo con **Posiziona firma**. La firma può essere ricordata volontariamente nella memoria locale del browser; **Dimentica firma** la elimina.
- Organizza le pagine nella barra laterale: inserisci un PDF dopo la pagina corrente, unisci più PDF alla fine, aggiungi pagine vuote, ruota, elimina o sposta. Riordina anche trascinando le miniature. **Estrai** crea un nuovo PDF da una selezione come `1,3-5`.
- **Annulla** e **Ripristina** conservano fino a 30 modifiche, limitate a circa 128 MiB di cronologia (un singolo documento molto grande può superare il limite).
- **Salva PDF** scarica un PDF standard. Il file originale sul computer non viene sovrascritto.

## Uso offline

La build contiene tutte le risorse PDF.js e pdf-lib necessarie. Non si carica nessuna libreria da CDN. In GitHub Pages, dopo il primo accesso, attendere il messaggio **Risorse offline pronte**: il service worker rende l'app utilizzabile anche in assenza di rete. Se il browser cancella i dati del sito, occorre riaprirlo online per ricreare la cache.

Il pacchetto ZIP di distribuzione include la cartella `dist/` pronta all'uso: non occorre Node.js né una connessione Internet. È necessario servire i file via localhost (i moduli JavaScript non sono affidabili via `file://`):

1. Estrai l'archivio in una cartella.
2. Su macOS, apri `avvia_pdf_studio.command` (richiede Python 3), oppure apri il Terminale nella cartella estratta e digita `python3 -m http.server 8765 --bind 127.0.0.1 --directory dist`.
3. Apri **http://127.0.0.1:8765/** nel browser. Mantieni il server locale in esecuzione. Per detenerlo premi Ctrl+C nel Terminale.
4. Su Windows, con Python 3 installato, usa `avvia_pdf_studio.bat`.

Il server locale distribuisce solamente i file dell'applicazione; nessun documento PDF viene caricato sul server. L'app non usa analytics o API remote. La firma memorizzata non è cifrata: non memorizzarla su un browser condiviso.

## Sviluppo e pubblicazione

Requisiti: Node.js 24 e npm.
```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Per GitHub Pages: nelle impostazioni del repository, **Settings → Pages → Build and deployment → Source → GitHub Actions**. Il workflow `.github/workflows/pages.yml` crea la build, verifica i test e pubblica `dist/`. Se non parte automaticamente dopo l'attivazione, aprire **Actions → Build and publish PDF Studio → Run workflow**.

Dipendenze fissate nel lockfile: PDF.js (`pdfjs-dist` 5.6.205, Apache 2.0) e pdf-lib (1.17.1, MIT). Le licenze delle librerie sono incluse nel pacchetto distribuito.

## Collaudo eseguito — 21 dicembre 2026

- Test unitari Node: 5/5 (intervalli, coordinate, ricerca, annotazioni native, riordinamento con AcroForm).
- Test end-to-end con Chromium headless, PDF sintetico multipagina e modulo: apertura/rendering, ricerca, zoom, evidenziazione, sottolineatura, commento, compilazione, testo libero, firma disegnata, persistenza della firma e importazione JPEG, rotazione, riordinamento, annulla/ripristina, estrazione, inserimento pagina vuota, eliminazione, unione e inserimento di altro PDF.
- Verifica indipendente con pypdf: il PDF salvato si apre; mantiene conteggio delle pagine, rotazione, campi compilati, annotazioni native, testo e risorse della firma.
- Ricaricamento dell'app a rete disattivata con nuova apertura del PDF e recupero della firma memorizzata: riuscito.
- Nessun errore JavaScript non gestito nella prova end-to-end.

Per ripetere il collaudo browser:
```bash
pip install playwright reportlab pypdf Pillow
python -m playwright install chromium
python tests/smoke.py
```
È possibile usare una diversa installazione di Chromium impostando `CHROMIUM_PATH`.

## Limiti della beta e obiettivi per 1.0

- Provare documenti reali, scansioni, PDF molto grandi, layout complessi e browser Safari/Firefox; i PDF senza livello di testo non sono ricercabili (OCR non incluso).
- La firma è un'immagine grafica, non una firma digitale con certificato. Modificare un documento già firmato digitalmente può invalidare la firma; conservare l'originale.
- I PDF protetti da password sono in sola lettura (dove PDF.js ne consente l'apertura); non si rimuove la protezione.
- XFA, JavaScript nei PDF, portfolios, multimedia e altri costrutti avanzati non sono supportati. Il testo libero usa Helvetica standard: non tutte le scritture Unicode sono disponibili.
- L'inserimento, l'unione e l'estrazione con moduli richiedono l'appiattimento dei campi nella copia importata/estratta, previa conferma; anche l'eliminazione di una pagina con campi può richiederlo. I campi nel PDF originale aperto non vengono modificati dall'estrazione. I segnalibri, i collegamenti interni e le strutture avanzate richiedono collaudo dedicato nei documenti risultanti.
- Il test browser è stato eseguito in Chromium, non su GitHub Pages. Verificare su Pages prima di rimuovere la v0.1 dal Bayes Factor Lab.

La versione 1.0 verrà rilasciata solo dopo questi controlli e un periodo di utilizzo reale.
