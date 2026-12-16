# Provador Virtual 3D e Visualização 3D

Inspecione peças individuais de perto em 3D ou prove looks completos em camadas no seu avatar 3D pessoal por todos os ângulos.

## Visão Geral

O **Provador Virtual 3D (`3D Try-On Dressing Room`)** permite girar em 360°, ampliar os tecidos, alternar as camadas do look e ver como um conjunto completo cai no seu avatar 3D antes de se vestir. Sempre que quiser examinar uma única peça isolada — como um moletom com capuz, uma camisa de gola, um par de saltos, uma bolsa ou um chapéu — o **3D View** abre essa peça imediatamente por conta própria, sem esperar o avatar carregar.

## Pré-requisitos

- Uma ou mais peças salvas no seu **Guarda-Roupa** (ou visualizadas na prévia em **Adicionar Item**).
- Um navegador moderno (Google Chrome ou Apple Safari) ou dispositivo móvel com suporte gráfico **WebGL** ativado.
- *(Opcional)* Medidas corporais salvas no seu **Perfil** para que o avatar 3D acompanhe suas proporções, além de fotos frontal, traseira e lateral agrupadas via **Item Groups** para texturas 3D em vários ângulos.

## Instruções Passo a Passo

1. **Abra o `3D Try-On` ou o `3D View` Independente**:
   - **Prova de Look Completo (`3D Try-On`)**: Toque em **3D Try-On** no **Planejador de Looks**, em Looks Salvos ou nos cartões do AI Stylist, ou toque em **3D Dressing Room** na tela do **Guarda-Roupa** ou na prévia de **Adicionar Item** (no Celular, abra **3D Try-On** pela prévia do Planejador de Looks).
   - **Visualização de Peça Única (`3D View`)**: Abra a página de detalhes de qualquer peça na Web e toque em **3D View** para inspecionar esse item sozinho imediatamente. Toque em **Show Avatar** dentro do estúdio a qualquer momento para ver como ele veste no seu modelo 3D, ou em **Garment Only** para ocultar o avatar novamente.
2. **Gire, Amplie e Troque os Ângulos da Câmera**:
   - Arraste em qualquer ponto da tela para girar em 360°, faça o gesto de pinça ou role para ampliar e use os botões predefinidos de câmera (**Full Body**, **Upper Body**, **Lower Body**, **Side view**, **Back view**, **360° Rotate** e **Reset**) para enquadrar todos os ângulos.
3. **Gerencie as Camadas do Look**:
   - Expanda **Outfit Layers** para ver as peças empilhadas na ordem natural de vestimenta (das blusas base e partes de baixo até casacos, calçados e acessórios).
   - Toque no ícone de **Olho** ao lado de qualquer camada para ocultá-la ou restaurá-la temporariamente, ou toque na linha de um item para abrir seus detalhes completos.
4. **Use Controles Inteligentes de Peças e Avisos de Conflito**:
   - Controles contextuais aparecem automaticamente quando peças compatíveis estão vestidas: **Hood On / Hood Off** (moletons e casacos com capuz), **Collar Open / Collar Buttoned** (camisas com gola; abotoam automaticamente com gravatas) e **Full Bandana / Folded Band** (bandanas e faixas de cabeça).
   - Se o seu look tiver um conflito de camadas, ative **Needs Attention** para marcar a peça afetada diretamente em 3D.
5. **Veja Fotos Multiângulo e Caimento Realista**:
   - Peças vinculadas com fotos de frente, costas e lateral via **Item Groups** exibem texturas reais fotografadas em todos os lados; itens com uma única foto geram automaticamente uma parte de trás limpa combinando.
   - Calçados com salto ajustam a postura e a altura do avatar, enquanto chapéus, hijabs, capuzes, luvas e calçados fechados recolhem suavemente cabelos, mãos ou pés sobrepostos.

## Resultados Esperados

O **3D View** abre peças individuais imediatamente por conta própria, enquanto o **3D Try-On** renderiza looks completos em camadas em 360° com rotação fluida, câmeras predefinidas, alternância de visibilidade por camada e controles funcionais de capuz, gola e bandana.

## Solução de Problemas

- **O estúdio 3D fica em branco depois de trocar de aba ou bloquear o celular**: Aguarde um instante o aviso automático **Restoring 3D Studio...** recarregar a visualização 3D. No Celular, toque em **Retry** ou toque em **Switch to 2D** para voltar na hora à prévia 2D do look sem perder suas escolhas.
- **O estúdio 3D não abre de jeito nenhum**: Verifique se o **WebGL** / aceleração de hardware está ativado nas configurações do navegador, ou tente outro navegador ou dispositivo moderno.
- **Os botões de Capuz, Gola ou Bandana não aparecem**: Esses controles inteligentes só aparecem automaticamente quando o look atual inclui uma peça compatível.

## Limitações

- As prévias 3D tanto na Web quanto no Celular exigem hardware e navegadores compatíveis com WebGL; dispositivos mais antigos sem suporte a WebGL devem usar a prévia 2D do Planejador de Looks.
- Se uma peça tiver apenas uma foto frontal (e não houver fotos traseiras ou laterais vinculadas via **Item Groups**), o motor 3D cria automaticamente uma parte traseira limpa combinando em vez de exibir estampas traseiras fotografadas.
- No aplicativo móvel, o **3D Try-On** abre atualmente pela prévia do **Planejador de Looks**; o **3D View** independente nas páginas de detalhes de peças individuais está disponível atualmente na Web.
