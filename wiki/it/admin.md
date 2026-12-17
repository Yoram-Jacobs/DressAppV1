# Pannello di Amministrazione di DressApp — Panoramica Architetturale e Manuale Utente

Questo documento offre un'analisi completa e autorevole del Pannello di Amministrazione di DressApp, illustrando l'interfaccia della dashboard frontend ([Admin.jsx](file:///C:/DressApp_AG/apps/web/src/pages/Admin.jsx)) e il relativo layer di API backend ([admin.py](file:///C:/DressApp_AG/backend/app/api/v1/admin.py)).

---

## 1. Sintesi Esecutiva e Proposta di Valore

### Panoramica Generale
Il Pannello di Amministrazione di DressApp è l'hub centrale per la supervisione della piattaforma, l'audit della monetizzazione, la configurazione dei modelli di intelligenza artificiale e la diagnostica di sistema. Fornisce agli amministratori una visuale fedele e in tempo reale sullo stato di salute della piattaforma, sui volumi di transazione del marketplace, sul consumo di crediti IA da parte degli utenti, sui gruppi di tester e sulle prestazioni dei microservizi IA a valle, senza richiedere l'accesso diretto al terminale o alla shell del database.

### Flusso Architetturale
Il diagramma seguente illustra l'interazione tra la dashboard frontend e i servizi backend, l'esecuzione di query sulle collection di MongoDB Atlas e i controlli di stato sui servizi a valle:

```mermaid
graph TD
    %% Frontend Layer
    subgraph Frontend [React Web Application]
        UI[Admin.jsx Dashboard]
        API[api.js client]
        UI --> API
    end

    %% Backend Router & Security
    subgraph Backend [FastAPI Backend Service]
        Router[admin.py Router]
        Auth[require_admin Dependency]
        Gateway[llm_gateway.py]
        Activity[provider_activity Tracker]
        
        API -- HTTP GET/POST --> Auth
        Auth --> Router
        Router --> Gateway
        Router --> Activity
    end

    %% Data Storage
    subgraph Storage [MongoDB Atlas M10]
        db_users[(db.users)]
        db_tx[(db.transactions)]
        db_topups[(db.credit_topups)]
        db_listings[(db.listings)]
        db_trends[(db.trend_reports)]
        db_config[(db.config)]
    end

    %% Downstream AI Service
    subgraph AI_Engines [Downstream AI Service]
        Gemini[Google Gemini 3.5 Flash-Lite]
    end

    Router --> db_users
    Router --> db_tx
    Router --> db_topups
    Router --> db_listings
    Router --> db_trends
    Router --> db_config
    
    %% Downstream Probe
    Router -- text('ping') --> Gemini
```

### Funzionalità Amministrative Chiave
- **Visibilità dei KPI in Tempo Reale**: Metriche riassuntive riguardanti utenti attivi, capi totali nel guardaroba, volumi del marketplace, commissioni della piattaforma, chiamate allo stylist e report Trend Scout pubblicati.
- **Autenticazione Sicura**: L'accesso in produzione è protetto rigidamente dall'autenticazione con Google OAuth (`ADMIN_EMAILS`); i vecchi pulsanti di bypass non autenticati sono stati rimossi.
- **Governance Unificata dell'Instradamento IA**: Diagnostica live e verifica ping per il gateway **Google Gemini 3.5 Flash-Lite** che alimenta i flussi di Stylist, Vision, Suitcase e Trend Scout.
- **Sicurezza e Moderazione del Marketplace**: Capacità immediata di esaminare, sospendere o ripristinare annunci e di gestire i privilegi degli utenti.

---

## 2. Manuale Utente Completo

### Topologia dell'Interfaccia Visiva
Il pannello di amministrazione è strutturato con una visualizzazione pulita a schede, ottimizzata per operazioni amministrative ad alta densità:

```
+-------------------------------------------------------------------------------+
|  DressApp (Admin Console)                              [Return to App]        |
|  ---------------------------------------------------------------------------  |
|  [ Overview ]  [ Providers ]  [ Trend Scout ]  [ Users ]  [ Listings ]  ...   |
+-------------------------------------------------------------------------------+
|  OVERVIEW TAB                                                                 |
|  +------------------+  +------------------+  +------------------+  +-------+  |
|  | Active Users     |  | Closet Inventory |  | Active Listings  |  | Gross |  |
|  | 18 (+2 today)    |  | 340 garments     |  | 8 items listed   |  | $140  |  |
|  +------------------+  +------------------+  +------------------+  +-------+  |
|                                                                               |
|  +-------------------------------------------------------------------------+  |
|  | Downstream Provider Activity (Rolling 200 calls)                        |  |
|  | gemini-flash: 142 calls (0% err, 280ms) | openweather: 38 calls (0%)    |  |
|  +-------------------------------------------------------------------------+  |
+-------------------------------------------------------------------------------+
```

### Procedure Operative

#### 1. Scheda Panoramica (Overview)
- **Schede Metriche**: Contatori in tempo reale per Utenti Registrati, Capi Totali, Annunci nel Marketplace, Transazioni, Volume Lordo, Commissioni di Piattaforma e Attività dello Stylist.
- **Monitor Attività Provider**: Telemetria mobile per gli endpoint di intelligenza artificiale e meteo collegati, con monitoraggio del numero di chiamate, delle percentuali di errore e dei benchmark di latenza (mediana e p95).

#### 2. Scheda Provider (Providers)
- **Gateway Google Gemini**: Visualizza lo stato di configurazione e la salute della connessione per l'SDK nativo `google-genai` (`gemini-3.5-flash-lite`) che alimenta le pipeline di Stylist, Vision, Suitcase e Trend Scout.

#### 3. Scheda Utenti (Users)
- **Directory Utenti**: Elenco ricercabile con indirizzo email, ruolo assegnato (`user`, `tester`, `admin`), piano attivo (`free`, `manager`, `pro`), saldo crediti e cronologia delle transazioni.
- **Gestione dei Ruoli**: Azioni con un solo clic per promuovere utenti ad amministratore o modificare i privilegi dei tester.
- **Identificazione Gruppo Tester**: Un badge visivo contraddistingue gli account registrati nel programma di test gratuito.

#### 4. Schede Annunci e Transazioni (Listings & Transactions)
- **Monitoraggio Annunci**: Filtraggio in base allo stato (`active`, `paused`, `sold`, `removed`). Gli amministratori possono moderare e sospendere immediatamente gli annunci non conformi.
- **Audit Finanziario**: Riepiloga volume lordo, commissioni di piattaforma incassate, commissioni dei gateway di pagamento e pagamenti netti ai venditori.

---

## 3. Stack Tecnologico e Approfondimento sulle Funzionalità

### Autenticazione e Autorizzazione
- **Protezione delle Dipendenze**: Gli endpoint API applicano la dipendenza `require_admin` in `backend/app/api/v1/admin.py`, verificando che l'email estratta dal token JWT sia inclusa nella variabile d'ambiente di produzione `ADMIN_EMAILS`.
- **Integrazione Google OAuth**: L'accesso in produzione avviene tramite Google OAuth (`dressappdeveloper@gmail.com`), rimuovendo scorciatoie locali statiche per garantire la massima sicurezza.

### Infrastruttura Unificata di Routing IA
- **Motore Primario**: Google Gemini (`gemini-3.5-flash-lite`) gestisce le richieste per lo stylist in produzione, l'analisi visiva dei capi, la pianificazione valigia e la localizzazione di Trend Scout tramite `backend/app/services/llm_gateway.py` e `backend/app/services/vision/service.py`.

### Operazioni sul Database
- **Aggregazioni MongoDB Atlas**:
  - Calcola i totali finanziari delle transazioni andate a buon fine:
    ```python
    pipeline = [{"$match": {"status": "paid"}}, {"$group": {"_id": None, "gross": {"$sum": "$financial.gross_cents"}}}]
    ```
  - Aggrega gli acquisti dei pacchetti di crediti prepagati:
    ```python
    topup_pipeline = [{"$match": {"status": "captured"}}, {"$group": {"_id": None, "total": {"$sum": "$amount_cents"}}}]
    ```
