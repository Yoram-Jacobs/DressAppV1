# Manual Técnico Completo do Usuário DressApp

Manual abrangente do usuário e guia de referência técnica para o ecossistema de guarda-roupa pessoal DressApp, motor de estilo, mercado circular e painéis de administração.

---

## 1. Visão Geral e Stack de Tecnologia

O DressApp é um gerenciador de guarda-roupa pessoal, consultor de estilo e mercado circular impulsionado por IA. Ele ajuda os usuários a gerenciar peças de roupa digitalmente, recortá-las e categorizá-las automaticamente, receber recomendações de looks baseadas no clima e na agenda, escanear Passaportes Digitais de Produtos da UE (DPP) e comercializar ou trocar peças.

### Proposta de Valor Principal
- **Digitalização de Guarda-Roupa**: Processamento de fotos capturadas ou enviadas com remoção automatizada de fundo, categorização de roupas e geração de etiquetas de atributos.
- **Planejador de Looks (Outfit Planner)**: Construtor interativo baseado em carrosséis e compartimentos dentro do AI Stylist com filtros de clima, agenda, código de vestimenta, estilo automático com IA em um toque e métricas de harmonia ao vivo.
- **Provador Virtual 3D e Visualização 3D (3D Try-On Dressing Room & 3D View)**: Estúdio WebGL 3D interativo para girar, ampliar, inspecionar peças individuais, alternar camadas e visualizar looks completos em camadas no seu avatar 3D na Web e no Celular.
- **AI Virtual Stylist**: Um agente conversacional que analisa de forma contextual seu guarda-roupa, eventos do Google Calendar e previsões meteorológicas locais para sugerir looks diários.
- **Mercado Circular (Circular Marketplace)**: Compra, venda, troca e aluguel seguro de roupas ponto a ponto (peer-to-peer) para reduzir o desperdício do fast fashion.
- **Análise de Custo por Uso (CPW)**: Insights sobre o valor de capitalização do guarda-roupa, taxas de utilização e otimização de uso.

### Arquitetura de Tecnologia
- **Backend Edge**: Python 3.11 com FastAPI, utilizando drivers assíncronos Motor conectados a um banco de dados dedicado MongoDB 7.0 local (on-premises) em armazenamento NVMe.
- **Frontend SPA e Estúdio 3D**: Aplicativo de página única (SPA) em React 19 utilizando stores personalizadas com `useSyncExternalStore` (`stylistStore`, `dailySuggestionsStore`, `useOutfitStore`, `useClosetStore`, `useSuitcaseStore`), Tailwind CSS, componentes Shadcn/UI, estúdio de provador 3D Three.js / React Three Fiber e `react-i18next` com suporte para 13 idiomas.
- **Otimização de Estado e Rede**: Deduplicação de requisições em andamento, cache de store de 15 minutos e revalidação de abas via `visibilitychange`, gerando zero requisições GET em segundo plano quando ocioso.
- **Aprendizado de Máquina Local e Dimensionamento**: Recorte de fundo local em CPU via U2-Net (`rembg`), segmentação de roupas SegFormer-b2, embeddings Fashion-CLIP e modelo de regressão de medidas corporais físicas ANSUR II (`body_predictor.py`). Modelos de visão Gemini alimentam a etiquetagem automática de roupas em todos os planos (com fallback local quando configurado).
- **STT/TTS Conversacional**: Reconhecimento de voz Web Speech em tempo real no cliente como alternativa, modulações multimodais do Gemini no servidor e motores offline Piper/Sherpa-ONNX no dispositivo.
- **Serviços de Integração Externa**: API OpenWeatherMap para dados meteorológicos, Google Calendar OAuth para exportação da agenda diária, preenchimento automático de endereço com OpenStreetMap (Nominatim) e APIs REST PayPal Subscriptions/Checkout.

---

## 2. Pré-requisitos

### Requisitos do Ambiente do Servidor (Host)
- **Hardware**: VPS com no mínimo 8 GB de RAM (ex.: VPS Hetzner CPX32 hospedando a produção `dressapp.co`).
- **Dependências**: Stack Docker e Docker Compose (incluindo MongoDB 7.0 local on-premises, backend, servidor de inferência eyes, frontend e terminação TLS do Caddy).
- **Variáveis de Ambiente**: Configuração de chaves de API (`GEMINI_API_KEY`, `EYES_API_TOKEN`, `DEEPGRAM_API_KEY`, `OPENWEATHER_API_KEY`, `PAYPAL_LIVE_CLIENT_ID/SECRET` e tokens OAuth do Google Calendar).

### Requisitos do Aplicativo para o Usuário
- **Navegador Web**: Google Chrome ou Apple Safari com WebGL ativado (necessários para renderização fluida do Estúdio 3D e compatibilidade completa com recursos de voz).
- **Aplicativo Móvel**: Aplicativo DressApp para iOS ou Android com suporte gráfico WebView para prévias 3D incorporadas a partir do Planejador de Looks.
- **Permissões**: Conceder permissão de Câmera (para fotos de roupas e leitura de códigos QR) e permissão de Microfone (para conversas por voz).
- **Configuração de Plataforma Zero-BYOK**: Todos os planos (**Free**, **Manager** e **Professional**) executam o mesmo serviço de estilo e visão sem exigir chaves de API fornecidas pelo usuário.
- **Rede**: Conexão ativa com a internet para escaneamento do guarda-roupa e estilo, com cache IndexedDB permitindo navegação offline pelo catálogo.

---

## 3. Instruções Passo a Passo

### 3.1 Cadastrando Roupas (Adicionando Itens)
PARADIGMAS DE CADASTRO: Fotografia, Passaportes Digitais de Produtos da UE e Recibos de Comércio Digital.

#### A. Câmera Interativa, Envio de Lotes Mistos e Roteamento Automático de 3 Fluxos
1. Navegue até a tela **Adicionar Item** (*Add Item*).
2. Selecione **Tirar Foto** (abre a câmera nativa do celular) ou clique em **Enviar Fotos** (abre o seletor de arquivos do sistema). Você pode enviar várias fotos com características mistas em um único lote (peças isoladas, looks completos em uma pessoa/manequim e pilhas/agrupamentos de roupas não vestidas) sem precisar escolher abas manuais de fluxo.
3. O cliente calcula o hash SHA-256 e o hash de diferença horizontal (dHash) de cada imagem no navegador (~100-180 ms) para verificar duplicatas no seu guarda-roupa.
4. Se uma correspondência for encontrada, o **Diálogo de Verificação de Duplicatas** será aberto mostrando as prévias correspondentes. Selecione **Pular** (*Skip*) ou **Adicionar mesmo assim** (*Add anyway*).
5. **Roteamento Automático de 3 Fluxos (`detect_photo_pipeline`)**: Para cada foto aceita, `clothing_parser.py` inspeciona as máscaras semânticas do SegFormer (`face_skin_ratio`, `anatomical_stack`, componentes conectados) e direciona automaticamente a foto para:
   - **Fluxo `single`**: Peça única isolada com recorte alfa de estúdio (`rembg` + interseção de máscara SegFormer).
   - **Fluxo `multi`**: Look com várias peças vestido por um modelo ou manequim, extraindo recortes distintos de parte superior, parte inferior, casacos, calçados e acessórios.
   - **Fluxo `mass`**: Agrupamentos de roupas não vestidas, composições flat-lay ou várias peças penduradas em ganchos (`parse_unworn_cluster`), separando componentes desconectados e executando divisão por cor watershed enquanto protege estampas frontais.
6. O servidor transmite quadros NDJSON progressivos (`detect`, `field`, `item`, `done`) em segundos, permitindo editar os detalhes imediatamente enquanto o backend conclui a etiquetagem — incluindo a classificação precisa entre **Moletons e Hoodies** (*Sweatshirts & Hoodies*) vs. **Camisetas** (*T-Shirt*) e mais de 60 **trajes tradicionais e culturais** nos 13 idiomas.
7. Verifique as tags detectadas automaticamente (cor, tecido, caimento, estampa, dress code, ocasião). Se o formato do recorte estiver incorreto, altere o menu suspenso **Categoria**; isso aciona o SegFormer para recortar a peça novamente de forma automática.
8. Clique em **Salvar** para exibir o item na grade do guarda-roupa imediatamente (~16 ms) enquanto a geração de miniaturas WebP e as reconstruções generativas Nano Banana são concluídas em segundo plano.

#### B. Escaneando Passaportes Digitais de Produtos da UE (DPP)
1. Toque no botão **Escanear QR (DPP)** na página Adicionar Item.
2. Conceda permissão de câmera e alinhe o código QR impresso na etiqueta da roupa, ou envie uma captura de tela salva do código QR.
3. O backend resolve a URL e executa verificações de segurança SSRF (bloqueando faixas de IP privados).
4. O sistema extrai os esquemas JSON-LD para obter marca, composição de materiais, rastreabilidade da cadeia de suprimentos, pegada de carbono e instruções de lavagem.
5. Revise os dados extraídos exibidos no painel sanfonado verde **Dados DPP Verificados** e clique em **Salvar**.

#### C. Importando Recibos de Comércio Digital
1. Abra a aba **Importação Digital** (*Digital Import*).
2. Escolha um submodo: **Colar Texto**, **Enviar Imagem**, **Enviar PDF** ou inserir um **Link da Web**.
3. O backend utiliza modelos de visão multimodal para extrair os dados da transação (marca, preço, tamanho, categoria).
4. Os campos extraídos são bloqueados por recibo para protegê-los contra futuras reanálises visuais. Clique em **Salvar** para confirmar.

---

### 3.2 AI Virtual Stylist Conversacional
Descreva seus dilemas de estilo e receba sugestões faladas de looks com as mãos livres.

1. Navegue até a tela **AI Stylist**.
2. Clique no ícone de microfone `[Microphone]` na barra de entrada do chat.
3. Fale sua solicitação (ex.: "Qual blusa combina com minha calça bege para um almoço ao ar livre em um dia chuvoso?").
4. Se o Web Speech for suportado, sua voz será transcrita ao vivo na caixa de texto. Caso contrário, o aplicativo grava um arquivo WebM e faz o envio.
5. O backend direciona as consultas de usuários gratuitos para o contêiner Eyes local (`Qwen 2.5 VL 3B` ajustado) e direciona os usuários dos planos Manager e Professional para o modelo rápido em nuvem (`Google Gemini 3.5 Flash`), com fallback automático para o motor Eyes local caso ocorram limites de requisições na nuvem.
6. O estilista processa o histórico do seu guarda-roupa, previsões meteorológicas locais e eventos da agenda para formular uma proposta de estilo.
7. O estilista fala a resposta usando perfis de voz pré-selecionados (`puck`, `aoede` ou `charon`).
8. Toque em **Ouvir resposta** (ou **Replay** no modo hebraico) no card para ouvir o áudio novamente.

---

### 3.3 Perfil, Preferências e Dependências de Subsistemas
A página de Perfil funciona como o painel de controle central do DressApp. Os campos de configuração impactam diretamente o desempenho, o roteamento e o comportamento dos módulos seguintes.

##### Dependências e Justificativa das Seções em Sanfona

1. **Fotos e Palco de Avatar Dinâmico 3D (`AvatarViewer2D`, `DynamicAvatar` e `closetGarmentFitter`)**
   - **Porque é importante?**: Renderiza a sua identidade visual em todas as telas de prova utilizando um palco de modo duplo: uma malha humana 3D MB-Lab WebGL realista (`avatar_male_1.glb` e `avatar_female_1.glb`, com alternativa SVG Bézier 2D) ou um recorte segmentado da sua fotografia de corpo real.
   - **Dependências do Subsistema**: O avatar 3D adapta-se dinamicamente numa tela ortográfica `200 x 450` de acordo com a sua altura e perímetros corporais (`scaleY` desacoplado de `scaleXZ`) e aplica 8 amostras realistas de tons de pele Monk (`SkinTonePicker.jsx`). Os recortes fotográficos têm o fundo removido via U2-Net local (`rembg`) e são reduzidos no navegador para um máximo de 1280px a 82% de qualidade para caberem no limite de 16 MB por documento do MongoDB. Tanto os 48 artigos pré-ajustados de onboarding como os recortes do guarda-roupa do utilizador são mapeados via `closetGarmentFitter.js` e deformação de faixas horizontais em tempo real (`FittedGarmentLayer`) sobre os ombros exatos, braços abertos, tronco, pernas em postura em A e pés do avatar 3D. Clique em *Remover Foto* para voltar instantaneamente ao avatar 3D.

2. **Perfil de Estilo (Regras de recato, Código de vestimenta)**
   - **Por que isso importa?**: Estabelece limites pessoais para os looks recomendados, evitando que a IA gere sugestões de estilo inadequadas.
   - **Dependências do subsistema**: Os parâmetros selecionados (ex.: restrições de vestimenta modesta) são enviados diretamente para os prompts de estilo do Gemini 3.5 Flash-Lite, filtrando as peças compatíveis do guarda-roupa antes de serem exibidas.

3. **Dados Pessoais (Nome, Telefone, Profissão)**
   - **Por que isso importa?**: Personaliza o tom de comunicação e direciona alertas de notificação.
   - **Dependências do subsistema**: O nome do usuário é inserido dinamicamente em e-mails e notificações push do sistema. O número de telefone serve como registro de contingência para alertas agendados. O parâmetro de profissão alimenta o LLM do estilista e o classificador de personalização do Trend Scout para adaptar as propostas.

4. **Medidas Corporais e Tamanhos (Modelo de Regressão ANSUR II e Preditor de Tamanhos)**
   - **Por que isso importa?**: Elimina dúvidas sobre tamanhos, permitindo o cálculo automático de tamanhos comerciais, comparação de medidas em lojas externas e sobreposição virtual precisa de camadas.
   - **Dependências do subsistema**: Inserir 4 parâmetros básicos (**Altura**, **Peso**, **Cintura**, **Comprimento do Pé**) aciona o modelo de regressão ANSUR II do scikit-learn (`body_predictor.py`) para prever automaticamente 6 dimensões estruturais (*Ombros*, *Tórax*, *Quadril*, *Manga*, *Entrepernas*, *Costura Externa*).
     - **Conversão Determinística de Tamanhos**: Uma vez previstas as medidas contínuas, o motor de tamanhos do backend as converte dinamicamente em tamanhos comerciais de varejo: **Tamanho de Camisa** (XS-XXL com base no tórax), **Tamanho de Calça** (Cintura em polegadas), **Tamanho de Calçado** (padrões masculino/feminino dos EUA e padrão da UE com base no comprimento do pé e gênero), **Tamanho de Vestido** (EUA 0-14+ com base no tórax, cintura e quadril) e **Tamanho de Sutiã** (Faixa + Taça com base no tórax e abaixo do busto estimado).
     - **Preenchimento Automático**: Esses tamanhos comerciais recomendados são preenchidos automaticamente nos campos do *Modo de Edição Detalhada* dentro do painel de perfil.
     - **Integrações**: As medidas são consultadas diretamente pelos scripts de conteúdo da extensão do Chrome **Assistente de Compras** (*Shopping Assistant*) para ler tabelas de medidas em sites parceiros (Zara, Asos) e recomendar tamanhos.

5. **Estilo de Vida (Estado civil, Sexo)**
   - **Por que isso importa?**: Personaliza as recomendações padrão e pontua os algoritmos de conteúdo.
   - **Dependências do subsistema**: A seleção de sexo afeta diretamente a lógica de classificação dos cards diários do Trend Scout. Se a categoria de um card de notícia não corresponder ao sexo do usuário, o algoritmo aplica uma penalidade de -2.0 pontos, reduzindo sua prioridade no feed.

6. **Roteamento de Modelos de IA e Planos de Assinatura (Roteamento em Níveis Zero-BYOK e Créditos)**
   - **Por que isso importa?**: Determina o roteamento de modelos por nível de assinatura e o consumo de créditos sem exigir nenhuma chave de API do usuário.
   - **Dependências do subsistema**: Usuários do plano gratuito são direcionados ao contêiner Eyes local (`Qwen 2.5 VL 3B` ajustado). Assinantes dos planos Manager e Professional são direcionados ao modelo rápido em nuvem (`Google Gemini 3.5 Flash`), com fallback automático de cota para o motor Eyes local.

7. **Agendador e Notificações Push (Frequência, alarme diário, foco de estilo)**
   - **Por que isso importa?**: Gerencia os envios automáticos diários de sugestões de estilo.
   - **Dependências do subsistema**: Ativa tarefas agendadas (`APScheduler`) no backend FastAPI. Todas as manhãs, dispara notificações push via `pywebpush` utilizando as chaves VAPID do cliente, correspondendo aos parâmetros de foco de estilo selecionados.

8. **Google Calendar (Sincronização OAuth, regras de exportação)**
   - **Por que isso importa?**: Conecta seu guarda-roupa diretamente aos seus compromissos reais da agenda.
   - **Dependências do subsistema**: Autentica via Google OAuth. O agendador consulta seu calendário para identificar eventos, formata os looks e envia os eventos diretamente para sua agenda do Google Calendar.

9. **Serviços de Localização (Rastreamento GPS, precisão meteorológica)**
   - **Por que isso importa?**: Coordena sugestões adequadas ao clima e filtros de raio para transações locais.
   - **Dependências do subsistema**: Aciona a geocodificação reversa via `navigator.geolocation`. As coordenadas são enviadas à API OpenWeatherMap para ajustar as recomendações do estilista (ex.: capa de chuva para tempestades). Também calcula distâncias para anúncios locais no Marketplace e especialistas (ex.: verificação de raio em Lisboa).

10. **Voz e Idioma (Seleção de voz do estilista virtual)**
    - **Por que isso importa?**: Define os dicionários regionais de texto e as modulações de voz.
    - **Dependências do subsistema**: Controla o idioma ativo para traduções via `react-i18next`. A seleção de voz mapeia códigos BCP-47 (ex.: `he-IL` ou `ar-JO`) para vozes de síntese Web Speech do cliente ou modelos offline Piper TTS.

11. **Convidar Amigos (API de compartilhamento de convite)**
    - **Por que isso importa?**: Oferece um ciclo viral para expansão gratuita da capacidade do guarda-roupa.
    - **Dependências do subsistema**: Anexa o ID do MongoDB de quem indicou à URL. Novos cadastros consultam dinamicamente esse ID e incrementam de forma atômica o campo `closet_capacity_bonus` do indicador em +10 vagas, atualizando os limites em `closet.py`.

---

### 3.4 Painel de Estatísticas do Guarda-Roupa (Wardrobe Insights)
Analise o valor de capitalização do guarda-roupa, acompanhando a utilização das peças e parâmetros de custo por uso.

1. Navegue até **Estatísticas do Guarda-Roupa** (*Wardrobe Insights*).
2. **Revisar Métricas**:
   - *Valor do Guarda-Roupa (Closet Worth)*: Soma dinâmica dos preços de compra.
   - *Utilização do Guarda-Roupa (Closet Utilization)*: Porcentagem de peças do armário usadas pelo menos uma vez.
   - *Custo Médio por Uso (CPW)*: Calculado como `Preço / Quantidade de Usos`.
3. **Gráficos de Distribuição**: Alterne as abas para ver visualizações Recharts:
   - *Paleta de Cores*: Distribuição dos códigos hexadecimais mapeados.
   - *Materiais*: Distribuição percentual de tecidos.
   - *Subcategorias*: Subcategorias mapeadas.
4. **Ranking de Eficiência**: Veja as 5 peças com as menores pontuações de Custo por Uso (CPW).

---

### 3.5 Planejador de Looks (Outfit Planner)
Combine, sobreponha camadas e revise looks completos usando carrosséis interativos, filtros inteligentes, estilo automático com IA em um toque e pontuação de compatibilidade.

1. Abra o **AI Stylist** e mude para a aba **Outfit Planner** (no celular, abra diretamente a visualização do Planejador de Looks).
2. **Defina Contexto e Filtros**:
   - Clique em **View 7-Day Planner** para ver seu calendário semanal de looks ou ative a chave **Google Calendar** em **Today's Agenda** para alinhar os looks aos compromissos de hoje.
   - Filtre as peças disponíveis por **Tag** ou escolha um código de vestimenta em **Style** (`All Styles`, `Casual`, `Smart-Casual`, `Business`, `Formal`, `Athletic`, `Traditional`). A previsão local é carregada automaticamente para orientar as camadas.
3. **Monte seu Look Manualmente**:
   - Escolha entre **Separates (Top & Bottom)** ou **Full Body (Dress / Jumpsuit / Sari)**. Alternar modos bloqueia os espaços conflitantes para evitar combinações incompatíveis acidentalmente (clique em **Switch to this** a qualquer momento para trocar).
   - Deslize ou navegue pelos carrosséis horizontais por categoria (**Outerwear**, **Full Body**, **Top**, **Bottom**, **Footwear** e **Accessories**), ativando ou desativando peças opcionais de **Outerwear** ou **Accessories**.
   - Toque em qualquer item centralizado na Web para abrir um cartão rápido de detalhes, ou no Celular use o ícone **Lock** em um espaço para fixar peças favoritas enquanto troca as outras.
4. **Use Estilo Automático com IA em um Toque (`Auto`)**: Toque em **Auto** (consome 1 crédito de IA) para girar os carrosséis e gerar um look adequado ao clima e à agenda a partir do seu guarda-roupa, com **Stylist's Advice** explicando por que a combinação funciona.
5. **Verifique Camadas e Pré-visualize no Avatar**:
   - Revise qualquer aviso ao vivo **Needs Attention** sobre conflitos térmicos ou de camadas e toque em uma sugestão de substituição para trocar na hora, ou toque em **Save Anyway**.
   - Na prévia do planejador abaixo, confira a tela do avatar 2D: quando o look inclui agasalho sobre uma blusa, aparecem lado a lado automaticamente as telas **With Outerwear** e **Without Outerwear**. Toque em qualquer peça no avatar para ir direto aos detalhes.
6. **Revise Harmonia e Métricas**: Abra **Pieces** para ver todas as peças do look, ou alterne para **Metrics** para visualizar barras de progresso e porcentagens em 6 critérios:
   - *Color Harmony* (harmonia de cores)
   - *Pattern Compatibility* (equilíbrio de estampas)
   - *Body Fitting* (caimento e silhueta)
   - *Weather Match* (adequação à temperatura e estação)
   - *Event Match* (adequação à ocasião)
   - *Location Match* (código de vestimenta e regras de modéstia)
7. **Salve, Renomeie, Compartilhe ou Prove em 3D**: Toque em **Save Outfit** para salvar o look na coleção, clique no ícone do lápis para editar nome ou descrição, use **Share** para compartilhar ou toque em **3D Try-On** para provar em 3D.
8. **Trocando peças em um Look diário**: No cartão ou na tela de detalhes do **Look diário** de hoje ou de amanhã no **Estilista**, toque em **Editar peças**, marque uma ou mais peças (`Toque em uma ou mais peças para trocar:`) e toque em **Trocar selecionadas** (ou **Cancelar**). O **Planejador** abre mostrando apenas as fileiras de categoria das camadas escolhidas, mantendo todos os outros itens intactos. Deslize para escolher substituições ou toque em **Mostrar todas as camadas** para exibir todas as fileiras de categoria (e **Apenas selecionadas** para restringir novamente). Toque em **Atualizar look diário** (ou **Atualizar mesmo assim** se aparecer um aviso de aquecimento ou camadas) para salvar o look atualizado no próprio lugar (`Sugestão diária atualizada!`, 0 créditos extras).

---

### 3.6 Provador Virtual 3D e Visualização 3D (3D Try-On Dressing Room & 3D View)
Inspecione peças individuais em 3D independente ou prove looks completos em camadas em um avatar 3D interativo e personalizável.

1. **Abra o `3D Try-On` ou `3D View`**:
   - **Prova de Look Completo (`3D Try-On`)**: Toque em **3D Try-On** no Planejador de Looks, Looks Salvos, cartões do AI Stylist ou no botão **3D Dressing Room** no seu **Guarda-Roupa (Closet)** ou na tela de prévia de **Adicionar Item** (e no Celular na prévia do Planejador de Looks).
   - **Visualização 3D Independente (`3D View`)**: Abra a página de detalhes de qualquer item e toque em **3D View** para inspecionar a peça sozinha em 3D na hora — sem baixar o modelo do avatar. Toque em **Show Avatar** no estúdio a qualquer momento para ver como veste no seu modelo 3D, ou em **Garment Only** para ocultar o avatar novamente.
2. **Navegue no Estúdio 3D**:
   - Arraste em qualquer ponto da tela para girar 360°, faça gesto de pinça ou role para ampliar e use os botões predefinidos de câmera (**Full Body**, **Upper Body**, **Lower Body**, **Side view**, **Back view**, **360° Rotate** e **Reset**) para enquadrar todos os ângulos.
3. **Personalize Ajuste, Camadas e Estados da Peça**:
   - Abra a gaveta retrátil **Outfit Layers** para ver as peças empilhadas na ordem física de vestimenta (da segunda pele aos agasalhos e acessórios). Clique no ícone **Eye** de qualquer camada para ocultar/exibir temporariamente, ou clique na linha para abrir os detalhes do item.
   - Alterne controles contextuais exibidos automaticamente quando aplicável: **Hood On / Hood Off** (moletons e casacos com capuz), **Collar Open / Collar Buttoned** (camisas com gola) e **Full Bandana / Folded Band** (bandanas e faixas de cabelo).
   - Se o look tiver conflito de camadas, ative **Needs Attention** para destacar a peça afetada diretamente em 3D.
4. **Fotos Multiângulo e Realismo das Camadas**:
   - Peças agrupadas com fotos frontais, traseiras e laterais via **Item Groups** renderizam texturas reais de tecido em múltiplos ângulos no 3D; peças com foto única sintetizam automaticamente uma textura traseira limpa combinando com a frente.
   - Calçados com salto ajustam naturalmente a postura e a altura do avatar, enquanto chapéus, hijabs, capuzes, luvas e calçados fechados retraem suavemente cabelos ou membros sobrepostos para evitar atravessamentos visuais.

---

### 3.7 Assistente de Mala (Suitcase Assistant)
Organize sua bagagem para viagens sem levar peso desnecessário.

1. Vá até a página **Mala** (*Suitcase*) e preencha o formulário de Contexto da Viagem (destino, datas de início/fim, categoria da viagem, eventos da agenda).
2. A IA gera uma lista de bagagem personalizada e looks diários com base na duração da viagem e nas previsões do tempo.
3. Revise o progresso da mala. Se faltar um item importante (ex.: guarda-chuva para chuva, roupa de banho para praia), o sistema avisa você e sugere opções compatíveis do marketplace ou de lojas locais.
4. Use o chat integrado para refinar as sugestões (ex.: "Mude o dia 2 para roupa casual noturna"). O assistente edita a mala preservando o restante da lista.
5. Toque em **Aprovar Mala** (*Approve Suitcase*) para finalizar seu plano.

---

### 3.8 Agendador e Lembretes Push
Configure alertas diários de estilo para receber recomendações de looks automaticamente.

1. Abra **Perfil** e vá até **Agendador e Push** (*Scheduler & Push*).
2. Ative as notificações, defina um horário diário, a frequência semanal e o tema de foco de estilo.
3. Todas as manhãs, a tarefa agendada em segundo plano (`APScheduler`) verifica a previsão do tempo e envia uma notificação push.
4. Toque na notificação no seu aparelho (ou veja na Central de Notificações do aplicativo web) para abrir uma janela com 3 sugestões de looks.
5. Salve uma sugestão diretamente no seu **Diário do Guarda-Roupa** (*Wardrobe Diary*), ou toque em **Editar peças** em um **Look diário** para trocar os itens selecionados no **Planejador** sem custo extra de créditos.

---

### 3.9 Marketplace (Revenda, Aluguel, Troca e Doação)
Participe do marketplace circular de moda ponto a ponto (peer-to-peer).

- **Criar um Anúncio**: Abra a página de detalhes de um item, selecione **Editar Intenção** (*Edit Intent*) e escolha uma opção pública:
  - *À Venda (For Sale)*: Informe o preço anunciado e a moeda (detecta sua moeda padrão pelas preferências regionais).
  - *Aluguel (Rent)*: Defina a diária de locação e as condições de empréstimo.
  - *Troca (Swap)*: Marque o item como aberto para permuta.
  - *Doação (Donate)*: Publique o item gratuitamente.
- **Sincronização de Estado**: Os anúncios são propagados para o feed automaticamente. O cliente utiliza `useSyncExternalStore` e cache IndexedDB para carregar parâmetros de busca com latência zero.
- **Sandbox de Prova Virtual**: Locatários e compradores podem testar como um item anunciado combina com as peças do seu próprio armário privado antes de finalizar a compra.
- **Checkout Transacional**:
  - *Compra/Aluguel*: Conclua a transação através dos botões integrados do PayPal. Os webhooks capturados notificam o vendedor, alteram o estado do anúncio para vendido/alugado e registram a transação no livro-razão descontando a taxa de 7% da plataforma.
  - *Permuta (Troca)*: Os interessados propõem trocas. O anunciante recebe e-mails de confirmação para aceitar ou recusar.

---

### 3.10 Painel de Administração (Admin Panel)
Validação de disponibilidade do sistema, escrituração financeira e gerenciamento de contas de usuários.

1. Navegue até `/admin` (disponível para perfis de administrador).
2. **Visão Geral (Overview)**: Audite os Volumes Brutos e os resumos de receita de Taxas da Plataforma. Inspecione a **Tabela de Atividade de Provedores** (*Provider Activity Table*) para ver estatísticas de disponibilidade (API do Gemini, latência do serviço de clima e taxas de erro).
3. **Provedores (Providers)**: Clique em **Verificar Chave** (*Verify Key*) para enviar um ping direto à API do Gemini. Alterne a chave **Substituição de Visão Eyes** (*Eyes Vision Override*) para direcionar a análise de imagens entre o endpoint padrão do Gemini e um contêiner local.
4. **Usuários (Users)**: Veja créditos ativos, funções e pagamentos acumulados. Use ações diretas para Promover ou Rebaixar usuários.
5. **Anúncios (Listings)**: Visualize os estados dos anúncios e alterne sinalizadores ativos para suspender itens fraudulentos.

---

## 4. Resultados Esperados

- **Cadastro de Peças**: Os itens preenchem imediatamente a grade do guarda-roupa (~16 ms). Os recortes de fundo geram resultados PNG limpos e transparentes.
- **Selo Verificado DPP**: Escanear passaportes válidos exibe o card informativo verde com detalhes de sustentabilidade.
- **Planejador de Looks**: Alternar entre Separates e Full Body bloqueia os espaços conflitantes de forma limpa, **Auto** gira os carrosséis com dicas de estilo da IA, telas duplas **With / Without Outerwear** aparecem ao lado de 6 métricas percentuais e as trocas de peças em um **Look diário** são salvas no próprio lugar (`Sugestão diária atualizada!`).
- **3D Try-On e 3D View**: A **3D View** independente abre diretamente na peça sem esperar a malha do avatar, enquanto o **3D Try-On** renderiza camadas em ordem física com rotação suave de 360°, controles funcionais de Capuz/Gola/Camadas e texturas multiângulo.
- **Resposta por Voz**: As respostas em texto do Estilista Virtual reproduzem áudio falado automaticamente com um indicador visual de onda sonora.
- **Assinaturas**: Fazer upgrade para um plano Manager ou Professional remove imediatamente o aviso de limite de capacidade do guarda-roupa.

---

## 5. Solução de Problemas

### Erro HTTP 402 Payment Required
- **Problema**: Cadastro bloqueado. Você atingiu o limite básico de 50 itens no guarda-roupa (ou até 150 itens com bônus de indicação).
- **Solução**: Acesse a **página de Preços** (`/pricing`) e assine o plano Manager ou Professional, ou compartilhe seu link de convite para ganhar +10 vagas por cadastro (até o máximo de 150 itens).

### Bloqueio SSRF / Erro de DNS no DPP
- **Problema**: A URL escaneada do passaporte QR falha ao ser analisada.
- **Solução**: O analisador bloqueia endereços IP privados (ex.: `127.0.0.1`, `192.168.x.x`) para proteger servidores internos. Certifique-se de que os códigos QR apontem para domínios públicos.

### Permissão de Câmera / Microfone Negada
- **Problema**: A janela de captura/leitura exibe uma tela de erro com 'X', ou a digitação por voz falha.
- **Solução**: Abra as permissões do navegador, habilite o acesso à Câmera e ao Microfone para o domínio e recarregue a página.

### Falha no Chat do Estilista / Limites de Requisição
- **Problema**: O chat exibe erros ou congela.
- **Solução**: O servidor intercepta os limites de taxa `429` do Gemini e recorre a um algoritmo de seleção baseado em regras ou ao motor local Eyes. Verifique sua conexão com a Internet.

### Tela em Branco ou Perda de Contexto no Estúdio 3D
- **Problema**: O provador 3D fica em branco após trocar de aba do navegador, bloquear o celular ou atingir limites de memória gráfica.
- **Solução**: Aguarde brevemente o banner automático **Restoring 3D Studio…** recarregar a cena WebGL. No Celular, toque em **Retry** no modal 3D ou toque em **Switch to 2D** para voltar imediatamente à prévia 2D do avatar. Confirme se a aceleração de hardware / WebGL está ativada no navegador.

### Picos de Falta de Memória (OOM) no VPS
- **Problema**: Picos de CPU/RAM durante processos de envio.
- **Solução**: O cadastro utiliza travas de fila sequenciais para lotes >5 itens. Certifique-se de que o servidor tenha pelo menos 4 GB de RAM.

---

## 6. Limitações

- **APIs Web Speech do Navegador**: A transcrição nativa de fala para texto é restrita ao Chrome e Safari; outros navegadores utilizam a entrada de texto padrão.
- **Requisito WebGL para o Estúdio 3D**: Tanto as prévias 3D na Web quanto no Celular exigem hardware e navegadores compatíveis com WebGL; dispositivos mais antigos sem suporte a WebGL devem usar a prévia 2D do Planejador de Looks.
- **Texturas Traseiras 3D com Foto Única**: Se uma peça tiver apenas uma foto frontal (e nenhuma foto traseira/lateral vinculada via **Item Group**), o motor 3D sintetiza automaticamente uma textura traseira limpa a partir do tecido frontal em vez de exibir estampas traseiras fotografadas.
- **Ponto de Entrada 3D no Celular**: No aplicativo móvel, o **3D Try-On** abre pela prévia do Planejador de Looks; a **3D View** independente em telas de detalhes de peças individuais está disponível atualmente na Web.
- **Créditos do Look diário**: Gerar uma nova sugestão diária usa 1 crédito no plano Gratuito, enquanto trocar peças individuais manualmente com **Editar peças** usa 0 créditos extras.
- **Modulações Offline no Cliente**: A síntese de voz offline Piper ONNX em dispositivos móveis utiliza menos perfis de voz do que o módulo de áudio Gemini no servidor.
- **Restrições de Tamanho de Imagem**: Envios de avatar e perfil são compactados localmente no navegador a 82% de qualidade para caber dentro do limite de documento de 16 MB do MongoDB.
- **Escopo de Leitura de Recibos**: Recibos muito borrados, distorcidos ou manuscritos podem falhar na extração de dados.
