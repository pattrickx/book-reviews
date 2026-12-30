/* Dados, sessão e salvamento simulados: só para o protótipo. */
(function () {
  "use strict";

  const PALETAS = [
    ["#1f4d4a", "#f7e6c8", "#e9b35f"], ["#f3b23c", "#6b1f2a", "#d9573f"], ["#e8d5b0", "#5b2b1c", "#b4532f"],
    ["#22264f", "#fbe9d0", "#f2c14e"], ["#b8322c", "#fff1dc", "#f2b8a0"], ["#f4ede1", "#8e1b22", "#b3202a"],
    ["#4a7c8c", "#fff6e3", "#cfe3dd"], ["#e07a3a", "#3b1a10", "#fbe0a6"], ["#5b3a6b", "#fbeaf2", "#d99ac0"]
  ];
  const DESENHOS = [
    (c) => '<circle cx="150" cy="280" r="88" fill="' + c + '"/><circle cx="150" cy="280" r="34" fill="#0003"/>',
    (c) => '<path d="M0 330q75-46 150 0t150 0v120H0z" fill="' + c + '"/><circle cx="150" cy="250" r="42" fill="' + c + '"/>',
    (c) => '<path d="M0 450 100 210M75 450l60-240M150 450V210M225 450l-60-240M300 450 200 210" stroke="' + c + '" stroke-width="15"/>',
    (c) => '<path d="m150 196 24 62 66 4-51 42 17 64-56-36-56 36 17-64-51-42 66-4z" fill="' + c + '"/>',
    (c) => '<g fill="none" stroke="' + c + '" stroke-width="7"><circle cx="150" cy="285" r="28"/><circle cx="150" cy="285" r="56"/><circle cx="150" cy="285" r="84"/></g>',
    (c) => '<path d="M150 200c58 0 74 66 96 250H54c22-184 38-250 96-250z" fill="' + c + '"/>',
    (c) => '<rect x="82" y="205" width="136" height="170" fill="' + c + '"/><path d="M102 238h96M102 268h96M102 298h96M102 328h60" stroke="#0005" stroke-width="7"/>'
  ];

  function capa(titulo, i) {
    const p = PALETAS[(i * 5) % PALETAS.length];
    const linhas = [];
    titulo.split(" ").forEach(function (palavra) {
      const ultima = linhas[linhas.length - 1];
      if (ultima && (ultima + " " + palavra).length <= 13) linhas[linhas.length - 1] = ultima + " " + palavra;
      else linhas.push(palavra);
    });
    const texto = linhas.map((l, n) => '<text x="150" y="' + (62 + n * 38) + '">' + l + "</text>").join("");
    return "data:image/svg+xml," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450" width="300" height="450"><rect width="300" height="450" fill="' + p[0] + '"/>' +
      DESENHOS[i % DESENHOS.length](p[2]) + '<g fill="' + p[1] + '" text-anchor="middle" font-family="Georgia,serif" font-size="32" font-weight="700">' + texto + "</g></svg>");
  }

  const CADAVER = [
    "Saboroso Cadáver, da escritora argentina Agustina Bazterrica, é uma distopia perturbadora que parte de uma premissa tão absurda quanto inquietante: o que aconteceria se a humanidade perdesse todas as outras fontes de carne e precisasse recorrer a si mesma para sobreviver?",
    "Na história, um vírus letal contamina os animais do planeta, tornando o consumo de sua carne impossível. Diante da crise, os governos legalizam a criação, a reprodução e o abate de seres humanos para consumo. O que antes seria considerado um dos maiores tabus da sociedade passa a fazer parte da economia, da política e do cotidiano. Nesse novo mundo, pessoas são classificadas, comercializadas e tratadas como mercadorias, enquanto uma série de eufemismos é utilizada para mascarar a brutalidade do sistema.",
    "A narrativa acompanha Marcos Tejo, funcionário de um frigorífico especializado no processamento de carne humana. Em meio à rotina de trabalho, ao afastamento da esposa e à deterioração da saúde do pai, Marcos parece viver em uma espécie de anestesia emocional, tentando não refletir muito sobre a natureza de sua profissão. Sua perspectiva começa a mudar quando recebe de presente uma mulher criada para o abate, dando início a uma relação que coloca em conflito os limites impostos por aquela sociedade.",
    "Apesar de não ter gostado tanto dos rumos que a narrativa toma em sua segunda metade, reconheço a importância das discussões levantadas pela autora. É uma obra que provoca, incomoda e permanece na cabeça do leitor, ainda que nem sempre consiga transformar todo esse desconforto em uma experiência literária satisfatória."
  ].join("\n\n");

  const RESTO = "\n\nO que mais funcionou para mim foi o ritmo: cada capítulo tem o tamanho certo e o livro nunca perde de vista o que quer dizer.\n\nNão é uma leitura perfeita. Alguns trechos se repetem e uma ou outra passagem pedia mais espaço, mas nada que me fizesse largar o livro.\n\nRecomendo para quem gosta de terminar a última página e ficar um tempo em silêncio, pensando no que acabou de ler.";

  // título, autor, ano, gênero, preço, preço anterior, nota, título do review, abertura do texto
  const LINHAS = [
    ["Saboroso Cadáver", "Agustina Bazterrica", 2022, "Distópico", 47.59, 74.9, 3, "Saboroso Cadáver: quando a humanidade se torna o próprio alimento", CADAVER],
    ["Jantar secreto", "Raphael Montes", 2016, "Suspense", 52.4, 74.9, 4, "Um convite que eu devia ter recusado", "Quatro amigos, um aluguel atrasado e a pior ideia que alguém já teve para pagar as contas no Rio de Janeiro."],
    ["Frieren e a jornada para o além vol. 10", "Kanehito Yamada", 2026, "Mangá", 38.99, 46.9, 5, "A saudade contada sem pressa", "Poucos mangás tratam o tempo com tanta delicadeza: aqui, cada lembrança pesa mais do que qualquer batalha."],
    ["Dom Casmurro", "Machado de Assis", 2019, "Clássicos", 24.9, null, 5, "Ciúme não é prova de amor", "Reli esperando decidir se Capitu traiu e terminei desconfiando apenas de quem conta a história."],
    ["O amor nos tempos do cólera", "Gabriel García Márquez", 2005, "Romance", 59.9, 79.9, 4, "Cinquenta anos de espera cabem num livro", "Florentino Ariza espera mais de meio século por Fermina Daza, e eu nunca soube se torcia por ele ou contra."],
    ["Torto arado", "Itamar Vieira Junior", 2019, "Ficção brasileira", 45.5, 69.9, 5, "A terra também fala", "Duas irmãs, uma faca e um silêncio que atravessa gerações no sertão da Chapada Diamantina."],
    ["A hora da estrela", "Clarice Lispector", 2020, "Romance", 32.9, null, 5, "Macabéa merecia mais do que o nosso olhar", "Em menos de cem páginas, Clarice me fez sentir culpa por todas as pessoas que já deixei de enxergar."],
    ["Kindred: laços de sangue", "Octavia E. Butler", 2017, "Ficção científica", 49.9, 64.9, 5, "Viagem no tempo sem nenhuma nostalgia", "Dana é arrastada para uma fazenda escravista do século XIX, e a cada volta deixa um pedaço de si para trás."],
    ["O conto da aia", "Margaret Atwood", 2017, "Distópico", 41.3, 59.9, 4, "Distopia que envelheceu perto demais", "O que assusta em Gilead não é a invenção, é perceber que nada ali precisou ser inventado."],
    ["Quarto de despejo", "Carolina Maria de Jesus", 2014, "Biografias", 36.8, null, 5, "O diário que me tirou o sono", "Carolina escreve a fome com uma precisão que nenhum romance que li conseguiu alcançar."],
    ["Vidas secas", "Graciliano Ramos", 2018, "Clássicos", 29.9, 44.9, 4, "Baleia e o amor que resta na seca", "Graciliano economiza palavras como quem economiza água, e cada frase chega ainda mais dura por isso."],
    ["Cartas para ninguém", null, null, null, null, null, 2, "Bonito, mas esqueci na semana seguinte", "As cartas são bem escritas, só que nenhuma delas me deu motivo para querer abrir a próxima."],
    ["1984", "George Orwell", 2009, "Distópico", 34.9, 54.9, 5, "O livro que mudou meu jeito de ler notícia", "Fazia anos que eu citava o Grande Irmão sem ter lido o livro, e descobri que citava errado."],
    ["Ensaio sobre a cegueira", "José Saramago", 1995, "Romance", 62.9, 84.9, 5, "Ninguém enxerga, todo mundo aparece", "Sem nomes e quase sem pontuação, Saramago mostra o que sobra da gente quando ninguém está olhando."],
    ["Orgulho e preconceito", "Jane Austen", 2018, "Clássicos", 27.5, null, 4, "A primeira impressão estava errada, a minha também", "Achei que encontraria um romance comportado e encontrei uma das narradoras mais debochadas que já li."],
    ["O sol é para todos", "Harper Lee", 2015, "Romance", 44.9, 59.9, 5, "Coragem vista da altura de uma criança", "Scout narra a injustiça com a franqueza de quem ainda não aprendeu a fingir que não viu."],
    ["Cem anos de solidão", "Gabriel García Márquez", 1977, "Romance", 57.9, 79.9, 5, "Precisei desenhar a árvore genealógica", "Entre tantos Aurelianos e José Arcadios, me perdi várias vezes, e foi perdida que mais gostei."],
    ["Memórias póstumas de Brás Cubas", "Machado de Assis", 2014, "Clássicos", 22.9, null, 5, "O defunto mais engraçado da literatura", "Um morto sem nada a perder conta a própria mediocridade, e eu ri de coisas que também faço."],
    ["Capitães da Areia", "Jorge Amado", 2008, "Ficção brasileira", 39.9, 54.9, 4, "Meninos que a cidade fingiu não ver", "Jorge Amado dá nome, medo e ternura a garotos que os jornais da Bahia só chamavam de bando."],
    ["A metamorfose", "Franz Kafka", 1997, "Clássicos", 31.9, null, 4, "O inseto era o menor dos problemas", "Gregor acorda transformado e a primeira preocupação dele é o horário do trem para o trabalho."],
    ["Duna", "Frank Herbert", 2017, "Ficção científica", 69.9, 99.9, 4, "Demorei cem páginas para sentir sede", "O começo exige paciência com tantos nomes, mas depois Arrakis fica mais real do que muita cidade."],
    ["Fahrenheit 451", "Ray Bradbury", 2012, "Distópico", 38.5, 52.9, 4, "O perigo de não sentir falta dos livros", "Mais do que as fogueiras, me incomodou que quase ninguém ali precisasse ser obrigado a parar de ler."],
    ["O morro dos ventos uivantes", "Emily Brontë", 2016, "Clássicos", 35.9, 49.9, 3, "Um amor que eu não desejo a ninguém", "Heathcliff e Catherine se destroem com tanta dedicação que precisei fechar o livro algumas vezes."],
    ["Frankenstein", "Mary Shelley", 2017, "Terror", 42.9, 64.9, 5, "O monstro só queria companhia", "Eu conhecia o monstro do cinema e não estava pronta para a tristeza da criatura que Shelley escreveu."],
    ["Grande sertão: veredas", "Guimarães Rosa", 2019, "Ficção brasileira", 79.9, 109.9, 5, "Aprendi a língua no meio do caminho", "As primeiras cinquenta páginas me venceram duas vezes; na terceira, o sertão finalmente abriu a porteira."],
    ["O cortiço", "Aluísio Azevedo", 2012, "Clássicos", 19.9, null, 3, "O prédio é o melhor personagem", "O cortiço respira, cresce e adoece com mais vida do que boa parte das pessoas que moram nele."],
    ["A redoma de vidro", "Sylvia Plath", 2019, "Romance", 46.9, 59.9, 4, "Uma tristeza descrita com muita clareza", "Esther tem tudo o que disseram que ela deveria querer, e o ar começa a faltar justamente aí."],
    ["Persépolis", "Marjane Satrapi", 2007, "Quadrinhos", 64.9, 89.9, 5, "Crescer enquanto o país muda de regra", "Marjane desenha a revolução iraniana na altura dos olhos de uma menina que só queria um tênis novo."],
    ["Maus", "Art Spiegelman", 2005, "Quadrinhos", 72.9, 94.9, 5, "A história do pai também é sobre o filho", "Os ratos e os gatos são só a porta de entrada para uma conversa difícil entre um filho e seu pai."],
    ["Pequena coreografia do adeus", "Aline Bei", 2021, "Ficção brasileira", 43.9, null, 4, "Um livro que se lê com o corpo", "Aline Bei quebra as linhas onde a personagem perde o fôlego, e acabei perdendo o meu junto."],
    ["O peso do pássaro morto", "Aline Bei", 2017, "Ficção brasileira", 40.9, 52.0, 5, "Uma vida inteira em poucas perdas", "A narradora vai dos oito aos cinquenta e dois anos, e em cada idade alguma coisa fica para trás."],
    ["Tudo é rio", "Carla Madeira", 2021, "Romance", 37.9, 54.9, 3, "A escrita me levou, a história me travou", "Carla Madeira escreve lindamente, e talvez por isso eu tenha demorado a admitir o que me incomodava."],
    ["Olhos d'água", "Conceição Evaristo", 2014, "Contos", 28.9, null, 5, "Contos curtos que não acabam", "Cada conto tem poucas páginas e continua comigo muito depois de eu ter virado para o próximo."],
    ["O avesso da pele", "Jeferson Tenório", 2020, "Ficção brasileira", 44.9, 64.9, 5, "Um filho reconstrói o pai em voz alta", "Pedro conversa com o pai que perdeu para a polícia, e esse “você” do texto acertou em cheio."],
    ["Crime e castigo", "Fiódor Dostoiévski", 2016, "Clássicos", 74.9, 98.0, 4, "O castigo começa bem antes da prisão", "Raskólnikov convence a si mesmo na primeira parte e passa o resto do livro tentando desconvencer."],
    ["O estrangeiro", "Albert Camus", 1979, "Clássicos", 33.9, null, 4, "Frio até no sol da Argélia", "Meursault não chora no enterro da mãe, e é isso que o mundo inteiro resolve julgar."],
    ["A revolução dos bichos", "George Orwell", 2007, "Distópico", 26.9, 39.9, 4, "Uma fábula com data de validade eterna", "Li em uma tarde e passei a semana reconhecendo porcos em lugares inesperados."],
    ["Drácula", "Bram Stoker", 2018, "Terror", 54.9, 79.9, 3, "O conde aparece menos do que eu queria", "O começo no castelo é excelente, mas depois o vampiro some atrás de muitas cartas e telegramas."],
    ["O iluminado", "Stephen King", 2017, "Terror", 56.9, 74.9, 5, "Não foi o hotel que mais me assustou", "O Overlook dá medo, mas o que tirou meu sono foi acompanhar Jack perdendo a paciência aos poucos."],
    ["E não sobrou nenhum", "Agatha Christie", 2014, "Suspense", 32.5, 44.9, 5, "Errei o culpado cinco vezes", "Dez desconhecidos numa ilha, uma cantiga infantil e a certeza de que eu não entendi nada até o fim."],
    ["A biblioteca da meia-noite", "Matt Haig", 2021, "Ficção", 35.9, 54.9, 2, "Boa ideia, final apressado", "A premissa das vidas não vividas é ótima, só que a lição de cada uma chega mastigada demais."],
    ["Klara e o Sol", "Kazuo Ishiguro", 2021, "Ficção científica", 58.9, 79.9, 4, "A máquina que acredita em milagre", "Klara observa a família humana com tanta atenção que fiquei com vergonha das minhas distrações."],
    ["Não me abandone jamais", "Kazuo Ishiguro", 2016, "Ficção científica", 51.9, 69.9, 5, "O horror contado em voz baixa", "Ishiguro esconde o absurdo no meio de lembranças de escola, e quando percebi já era tarde."],
    ["Sapiens", "Yuval Noah Harari", 2020, "História", 53.9, 79.9, 3, "Ótimas perguntas, respostas ligeiras", "É um passeio divertido por milhares de anos, desde que a gente desconfie das certezas do guia."],
    ["A paciente silenciosa", "Alex Michaelides", 2019, "Suspense", 36.9, 54.9, 3, "A virada segura o livro inteiro", "Uma pintora que não fala há anos e um terapeuta que fala demais: eu devia ter desconfiado antes."],
    ["Verity", "Colleen Hoover", 2020, "Suspense", 33.9, 49.9, 2, "Virei as páginas, mas revirei os olhos", "Terminei em dois dias, e isso conta a favor, mas quase todo susto depende de alguém agir sem sentido."],
    ["O nome do vento", "Patrick Rothfuss", 2009, "Fantasia", 48.9, 69.9, 4, "Um herói que conta vantagem muito bem", "Kvothe exagera em tudo, e a graça está em nunca saber quanto daquilo aconteceu mesmo."],
    ["Um defeito de cor", "Ana Maria Gonçalves", 2006, "Ficção brasileira", 89.9, 129.9, 5, "Quase mil páginas e eu queria mais", "Kehinde atravessa o oceano duas vezes, e no fim eu sentia que tinha feito a viagem com ela."]
  ];

  const REAIS = {
    "saboroso-cadaver": ["6555981881", "9786555981889", "https://m.media-amazon.com/images/I/710-G01oyrL.jpg"],
    "jantar-secreto": ["8535928359", "9788535928358", "https://m.media-amazon.com/images/I/71AeB1+8dZL.jpg"],
    "frieren-e-a-jornada-para-o-alem-vol-10": ["6525922518", "9786525922515", "https://m.media-amazon.com/images/I/91Ub-92UXxL.jpg"]
  };

  const slugify = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  let dia = Date.UTC(2026, 11, 29, 12);
  const livros = LINHAS.map(function (l, i) {
    const slug = slugify(l[0]);
    const real = REAIS[slug];
    const asin = real ? real[0] : "EXEMPLO" + String(i).padStart(3, "0");
    if (i) dia -= (4 + (i * 7) % 9) * 864e5;
    return {
      slug: slug, status: "published", created_at: new Date(dia).toISOString(), author_name: "Livrinho",
      book_title: l[0], book_author: l[1], book_year: l[2], book_genre: l[3], book_isbn: real ? real[1] : null, asin: asin,
      price_current: l[4], price_previous: l[5], discount_pct: l[5] ? Math.round((1 - l[4] / l[5]) * 1000) / 10 : null,
      reviewer_rating: l[6], review_title: l[7], review_body: l[8] === CADAVER ? l[8] : l[8] + RESTO,
      image_url: real ? real[2] : l[1] ? capa(l[0], i) : null,
      affiliate_url: "https://www.amazon.com.br/dp/" + asin + "?tag=exemplo-20"
    };
  });

  const CHAVE = "livrinho-proto-edicoes", SESSAO = "livrinho-proto-sessao";
  const edicoes = JSON.parse(sessionStorage.getItem(CHAVE) || "{}");

  const DO_LIVRO = ["book_title", "book_author", "book_genre", "book_year", "book_isbn", "image_url", "price_current", "price_previous"];
  const amazon = Object.fromEntries(livros.map((l) => [l.asin, Object.fromEntries(DO_LIVRO.map((c) => [c, l[c]]))]));
  Object.assign(amazon[livros.find((l) => l.slug === "cartas-para-ninguem").asin], { book_author: "Marina Duarte", book_year: 2023, price_current: 34.9 });
  amazon.EXEMPLO101 = {
    book_title: "Noites brancas", book_author: "Fiódor Dostoiévski", book_genre: "Clássicos", book_year: 2009, book_isbn: "9786500000016",
    image_url: capa("Noites brancas", 3), price_current: 36.9, price_previous: 49.9
  };
  amazon.EXEMPLO102 = {
    book_title: "O filho de mil homens", book_author: "Valter Hugo Mãe", book_genre: null, book_year: 2016, book_isbn: null,
    image_url: capa("O filho de mil homens", 6), price_current: 44.9, price_previous: null
  };

  livros.forEach((l) => Object.assign(l, edicoes[l.slug]));
  Object.keys(edicoes).filter((s) => !livros.some((l) => l.slug === s)).forEach((s) => livros.push(edicoes[s]));

  const url = new URLSearchParams(location.search);
  if (url.get("sessao")) sessionStorage.setItem(SESSAO, url.get("sessao"));
  const logado = sessionStorage.getItem(SESSAO) !== "visitante";
  document.documentElement.classList.toggle("logado", logado);
  const simulado = url.get("estado") || "";
  let falhar = simulado === "falha";

  // Faz o papel de PATCH /api/reviews/{slug}. A falha simulada acontece uma vez só.
  function gravar(slug, mudancas) {
    return new Promise(function (ok, erro) {
      setTimeout(function () {
        if (falhar) { falhar = false; erro(new Error("simulada")); return; }
        Object.assign(livros.find((l) => l.slug === slug), mudancas);
        edicoes[slug] = Object.assign(edicoes[slug] || {}, mudancas);
        sessionStorage.setItem(CHAVE, JSON.stringify(edicoes));
        ok();
      }, 450);
    });
  }

  // Faz o papel de POST /api/reviews seguido da publicação.
  function criar(dados) {
    const slug = slugify(dados.book_title);
    if (livros.some((l) => l.slug === slug)) return Promise.reject(new Error("duplicado"));
    const review = { slug: slug, status: "published", created_at: new Date().toISOString() };
    livros.push(review);
    return gravar(slug, Object.assign({}, review, dados)).catch(function (e) { livros.pop(); throw e; });
  }

  // Faz o papel de POST /api/affiliate/extract, já com os nomes de campo do review.
  function buscarLivro(asin) {
    return new Promise(function (ok) {
      setTimeout(function () {
        if (amazon[asin]) ok({ status: "verified", product: amazon[asin] });
        else ok({ status: "pending", aviso: asin === "EXEMPLO999" ? "" : "O protótipo só conhece os links de exemplo do rodapé." });
      }, 1200);
    });
  }

  let toastTimer = null;
  function toast(texto, botao, acao, falhou) {
    const caixa = document.getElementById("toast");
    clearTimeout(toastTimer);
    caixa.innerHTML = "<span></span>";
    caixa.firstChild.textContent = texto;
    caixa.classList.toggle("falhou", !!falhou);
    if (botao) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = botao;
      b.addEventListener("click", function () { caixa.hidden = true; acao(); });
      caixa.append(b);
    }
    caixa.hidden = false;
    if (!falhou) toastTimer = setTimeout(function () { caixa.hidden = true; }, 8000);
  }

  function irPara(chave, valor) {
    const p = new URLSearchParams(location.search);
    p.delete("sessao");
    if (valor) p.set(chave, valor); else p.delete(chave);
    location.search = p.toString();
  }

  document.addEventListener("click", function (e) {
    const proto = e.target.closest("[data-proto]");
    if (proto) irPara(...proto.dataset.proto.split("="));
    if (e.target.closest("[data-entrar]")) irPara("sessao", "logado");
    if (e.target.closest("[data-sair]")) irPara("sessao", "visitante");
    if (e.target.closest("[data-restaurar]")) { sessionStorage.removeItem(CHAVE); sessionStorage.removeItem("livrinho-proto-rascunho"); location.reload(); }
  });
  document.addEventListener("DOMContentLoaded", function () {
    const aviso = sessionStorage.getItem("livrinho-proto-aviso");
    if (aviso) { sessionStorage.removeItem("livrinho-proto-aviso"); toast(aviso); }
    document.querySelectorAll("[data-proto]").forEach(function (b) {
      const [chave, valor] = b.dataset.proto.split("=");
      b.setAttribute("aria-pressed", String(valor === (chave === "sessao" ? (logado ? "logado" : "visitante") : simulado)));
    });
  });

  window.Exemplo = { livros, logado, simulado, gravar, criar, buscarLivro, toast };
})();
