// Question bank of Office Quizz: school subjects, from primary school to high school. Pure data plus a picker:
// randomness only from the rng passed in. Each entry is [subject, question, right answer, wrong, wrong, wrong];
// the options are shuffled when asked. Keep questions under 70 characters and options under 26: they are read at a
// glance from two metres away. Avoid facts that expire (records, office holders, prices) and anything a teacher
// would answer with "depends".

// ---- block 1: everybody knows, the fastest hand wins
const EASY = [
  ['Português', 'Qual é o plural de "pão"?', 'Pães', 'Pãos', 'Pões', 'Pãezes'],
  ['Português', 'Qual é o antônimo de "alegre"?', 'Triste', 'Contente', 'Feliz', 'Animado'],
  ['Português', 'Quantas letras tem o nosso alfabeto?', '26', '23', '24', '28'],
  ['Português', 'Qual destas palavras é um verbo?', 'Correr', 'Mesa', 'Bonito', 'Rapidez'],
  ['Português', 'Qual é o feminino de "ator"?', 'Atriz', 'Atora', 'Atoriza', 'Atrina'],
  ['Português', '"Cachorro" tem quantas sílabas?', '3', '2', '4', '5'],
  ['Português', 'Qual destas palavras está escrita certo?', 'Exceção', 'Excessão', 'Esceção', 'Exeção'],
  ['Matemática', 'Quanto é 7 x 8?', '56', '54', '48', '63'],
  ['Matemática', 'Quantos lados tem um hexágono?', '6', '5', '7', '8'],
  ['Matemática', 'Quanto é a metade de 150?', '75', '70', '65', '80'],
  ['Matemática', 'Quantos minutos tem uma hora e meia?', '90', '80', '100', '120'],
  ['Matemática', 'Quanto é 1000 menos 1?', '999', '990', '900', '989'],
  ['Matemática', 'Quantos graus tem um ângulo reto?', '90', '45', '180', '60'],
  ['Matemática', 'Quantas unidades tem uma dúzia e meia?', '18', '15', '16', '24'],
  ['Ciências', 'Qual é o planeta mais próximo do Sol?', 'Mercúrio', 'Vênus', 'Terra', 'Marte'],
  ['Ciências', 'Que gás os seres humanos precisam respirar para viver?', 'Oxigênio', 'Hélio', 'Gás carbônico', 'Hidrogênio'],
  ['Ciências', 'Qual órgão bombeia o sangue pelo corpo?', 'Coração', 'Pulmão', 'Fígado', 'Estômago'],
  ['Ciências', 'A baleia é um…', 'Mamífero', 'Peixe', 'Réptil', 'Anfíbio'],
  ['Ciências', 'Quantas patas tem uma aranha?', '8', '6', '10', '4'],
  ['Ciências', 'O gelo é a água em qual estado?', 'Sólido', 'Líquido', 'Gasoso', 'Plasma'],
  ['Ciências', 'Em que o girino se transforma?', 'Sapo', 'Peixe', 'Lagarto', 'Borboleta'],
  ['História', 'Quem chegou ao Brasil com sua esquadra em 1500?', 'Pedro Álvares Cabral', 'Cristóvão Colombo', 'Vasco da Gama', 'Dom Pedro I'],
  ['História', 'Quem proclamou a Independência do Brasil?', 'Dom Pedro I', 'Dom Pedro II', 'Tiradentes', 'Dom João VI'],
  ['História', 'Os faraós governavam qual civilização antiga?', 'Egito', 'Roma', 'Grécia', 'China'],
  ['História', 'Qual princesa assinou a Lei Áurea?', 'Isabel', 'Leopoldina', 'Carlota', 'Diana'],
  ['Geografia', 'Em qual continente fica o Brasil?', 'América', 'África', 'Europa', 'Ásia'],
  ['Geografia', 'Qual é a capital da França?', 'Paris', 'Londres', 'Roma', 'Madri'],
  ['Geografia', 'Qual é a capital da Bahia?', 'Salvador', 'Recife', 'Fortaleza', 'Aracaju'],
  ['Geografia', 'Quantos estados tem o Brasil, sem contar o Distrito Federal?', '26', '25', '27', '24'],
  ['Geografia', 'O Sol nasce em qual direção?', 'Leste', 'Oeste', 'Norte', 'Sul'],
  ['Inglês', 'Como se diz "gato" em inglês?', 'Cat', 'Dog', 'Rat', 'Cow'],
  ['Inglês', 'Que cor é "yellow"?', 'Amarelo', 'Verde', 'Roxo', 'Vermelho'],
  ['Inglês', 'Que dia da semana é "Sunday"?', 'Domingo', 'Sábado', 'Segunda', 'Sexta'],
  ['Artes', 'Azul com amarelo dá qual cor?', 'Verde', 'Roxo', 'Laranja', 'Marrom'],
  ['Artes', 'Quantas cordas tem um violão comum?', '6', '4', '5', '8'],
  ['Educação física', 'De quantos em quantos anos acontece a Copa do Mundo?', '4', '2', '3', '5'],
];

// ---- block 2: needs a second of thought
const MEDIUM = [
  ['Português', 'Qual é o coletivo de lobos?', 'Alcateia', 'Matilha', 'Manada', 'Cardume'],
  ['Português', 'Quem criou o Sítio do Picapau Amarelo?', 'Monteiro Lobato', 'Ziraldo', 'Ruth Rocha', 'Mauricio de Sousa'],
  ['Português', 'Em "Ela correu muito", a palavra "muito" é um…', 'Advérbio', 'Verbo', 'Substantivo', 'Artigo'],
  ['Português', 'Qual destas palavras é proparoxítona?', 'Lâmpada', 'Café', 'Mesa', 'Jacaré'],
  ['Português', 'Quem escreveu "Romeu e Julieta"?', 'William Shakespeare', 'Miguel de Cervantes', 'Victor Hugo', 'Machado de Assis'],
  ['Português', '"O vento sussurrava" usa qual figura de linguagem?', 'Personificação', 'Hipérbole', 'Ironia', 'Pleonasmo'],
  ['Matemática', 'Quanto é 15% de 200?', '30', '15', '20', '35'],
  ['Matemática', 'Qual é a raiz quadrada de 144?', '12', '14', '11', '16'],
  ['Matemática', 'A soma dos ângulos internos de um triângulo é…', '180°', '90°', '270°', '360°'],
  ['Matemática', 'Qual destes números é primo?', '17', '15', '21', '27'],
  ['Matemática', 'Quanto é 3/4 de 40?', '30', '20', '25', '35'],
  ['Matemática', 'Qual é a área de um retângulo de 6 m por 4 m?', '24 m²', '10 m²', '20 m²', '12 m²'],
  ['Matemática', 'Quanto é 2 elevado à 5ª potência?', '32', '10', '25', '64'],
  ['Ciências', 'Como as plantas produzem o próprio alimento?', 'Fotossíntese', 'Digestão', 'Fermentação', 'Transpiração'],
  ['Ciências', 'Qual é o maior planeta do Sistema Solar?', 'Júpiter', 'Saturno', 'Netuno', 'Terra'],
  ['Ciências', 'Qual é o maior órgão do corpo humano?', 'Pele', 'Fígado', 'Pulmão', 'Intestino'],
  ['Ciências', 'Qual é a fórmula química da água?', 'H2O', 'CO2', 'O2', 'NaCl'],
  ['Ciências', 'Qual destes animais é um anfíbio?', 'Sapo', 'Jacaré', 'Tartaruga', 'Cobra'],
  ['Ciências', 'Qual vitamina a pele produz com a luz do Sol?', 'Vitamina D', 'Vitamina C', 'Vitamina A', 'Vitamina K'],
  ['Ciências', 'Qual parte da planta absorve água do solo?', 'Raiz', 'Folha', 'Flor', 'Fruto'],
  ['História', 'Em que ano o Brasil ficou independente?', '1822', '1500', '1889', '1808'],
  ['História', 'Quem foi o primeiro presidente do Brasil?', 'Deodoro da Fonseca', 'Getúlio Vargas', 'Floriano Peixoto', 'Prudente de Morais'],
  ['História', 'Em que ano foi abolida a escravidão no Brasil?', '1888', '1822', '1889', '1850'],
  ['História', 'Quem liderou o Quilombo dos Palmares?', 'Zumbi', 'Tiradentes', 'Lampião', 'Antônio Conselheiro'],
  ['História', 'Em qual cidade ficava o Coliseu dos gladiadores?', 'Roma', 'Atenas', 'Cairo', 'Esparta'],
  ['História', 'O navio Titanic afundou depois de bater em quê?', 'Um iceberg', 'Um recife', 'Outro navio', 'Uma baleia'],
  ['Geografia', 'Qual é o maior país do mundo em território?', 'Rússia', 'China', 'Canadá', 'Brasil'],
  ['Geografia', 'Qual é a capital da Argentina?', 'Buenos Aires', 'Montevidéu', 'Santiago', 'Assunção'],
  ['Geografia', 'Que linha imaginária divide a Terra em Norte e Sul?', 'Equador', 'Greenwich', 'Trópico de Câncer', 'Círculo Polar'],
  ['Geografia', 'Qual bioma brasileiro só existe no Brasil?', 'Caatinga', 'Amazônia', 'Pantanal', 'Pampa'],
  ['Geografia', 'Em qual oceano o Rio Amazonas deságua?', 'Atlântico', 'Pacífico', 'Índico', 'Ártico'],
  ['Geografia', 'Em qual país fica a Torre de Pisa?', 'Itália', 'França', 'Espanha', 'Grécia'],
  ['Inglês', 'Em inglês, "I go" no passado simples vira "I…"', 'went', 'goed', 'gone', 'going'],
  ['Inglês', 'Qual é o plural de "child" em inglês?', 'Children', 'Childs', 'Childes', 'Childrens'],
  ['Artes', 'Quem pintou "A Noite Estrelada"?', 'Van Gogh', 'Picasso', 'Monet', 'Da Vinci'],
  ['Educação física', 'Quantos jogadores cada time de vôlei tem em quadra?', '6', '5', '7', '11'],
];

// ---- block 3: the pressing hand hesitates
const HARD = [
  ['Português', 'Qual é o sujeito em "Choveu ontem à noite"?', 'Não tem sujeito', 'Ontem', 'Noite', 'Sujeito oculto'],
  ['Português', 'Quem escreveu "Vidas Secas"?', 'Graciliano Ramos', 'Jorge Amado', 'Rachel de Queiroz', 'Euclides da Cunha'],
  ['Português', 'Quem escreveu "Grande Sertão: Veredas"?', 'Guimarães Rosa', 'Graciliano Ramos', 'José Lins do Rego', 'Érico Veríssimo'],
  ['Português', '"Subir para cima" é um exemplo de…', 'Pleonasmo', 'Metáfora', 'Antítese', 'Eufemismo'],
  ['Português', 'Capitu é personagem de qual livro?', 'Dom Casmurro', 'Iracema', 'O Cortiço', 'Senhora'],
  ['Português', 'Um poema de 14 versos em forma fixa se chama…', 'Soneto', 'Haicai', 'Cordel', 'Ode'],
  ['Matemática', 'Se 2x + 6 = 20, quanto vale x?', '7', '6', '8', '13'],
  ['Matemática', 'Quais lados formam um triângulo retângulo?', '3, 4 e 5', '2, 3 e 4', '4, 5 e 6', '1, 2 e 3'],
  ['Matemática', 'Qual é o menor número primo?', '2', '1', '3', '0'],
  ['Matemática', 'Quanto é 5! (cinco fatorial)?', '120', '25', '60', '100'],
  ['Matemática', 'Quanto é 0,5 x 0,5?', '0,25', '2,5', '1', '0,1'],
  ['Matemática', 'Quantos lados tem um dodecágono?', '12', '10', '20', '22'],
  ['Matemática', 'Qual é o perímetro de um quadrado de área 49?', '28', '14', '21', '49'],
  ['Matemática', 'Qual é o MMC de 4 e 6?', '12', '24', '2', '10'],
  ['Ciências', 'Qual parte da célula guarda o DNA nos animais e plantas?', 'Núcleo', 'Membrana', 'Parede celular', 'Vacúolo'],
  ['Ciências', 'Qual gás é o mais abundante no ar?', 'Nitrogênio', 'Oxigênio', 'Gás carbônico', 'Argônio'],
  ['Ciências', 'Qual é o menor osso do corpo humano?', 'Estribo', 'Fêmur', 'Rótula', 'Falange'],
  ['Ciências', 'Em que órgão a insulina é produzida?', 'Pâncreas', 'Fígado', 'Rim', 'Baço'],
  ['Ciências', 'Quem propôs a evolução por seleção natural?', 'Charles Darwin', 'Isaac Newton', 'Louis Pasteur', 'Gregor Mendel'],
  ['Ciências', 'Qual é o símbolo químico do sódio?', 'Na', 'So', 'S', 'Sd'],
  ['Ciências', 'A unidade de força no Sistema Internacional é o…', 'Newton', 'Joule', 'Watt', 'Pascal'],
  ['História', 'Em que ano começou a Revolução Francesa?', '1789', '1689', '1889', '1815'],
  ['História', 'Em que ano terminou a Segunda Guerra Mundial?', '1945', '1918', '1939', '1950'],
  ['História', 'Em que ano a República foi proclamada no Brasil?', '1889', '1822', '1888', '1891'],
  ['História', 'Tiradentes participou de qual movimento?', 'Inconfidência Mineira', 'Farroupilha', 'Cabanagem', 'Canudos'],
  ['História', 'Qual povo construiu Machu Picchu?', 'Incas', 'Maias', 'Astecas', 'Guaranis'],
  ['História', 'A Guerra dos Farrapos aconteceu em qual região?', 'Sul', 'Norte', 'Nordeste', 'Centro-Oeste'],
  ['História', 'Quem foi o líder da independência da Índia?', 'Mahatma Gandhi', 'Nelson Mandela', 'Mao Tsé-Tung', 'Simón Bolívar'],
  ['Geografia', 'Qual é a capital do Canadá?', 'Ottawa', 'Toronto', 'Montreal', 'Vancouver'],
  ['Geografia', 'Qual é a montanha mais alta do mundo?', 'Everest', 'K2', 'Aconcágua', 'Kilimanjaro'],
  ['Geografia', 'Qual destes países fica nos dois lados: Europa e Ásia?', 'Turquia', 'Portugal', 'Japão', 'Egito'],
  ['Geografia', 'Qual estado brasileiro tem a capital Macapá?', 'Amapá', 'Acre', 'Roraima', 'Rondônia'],
  ['Geografia', 'Qual é o maior bioma do Brasil?', 'Amazônia', 'Cerrado', 'Mata Atlântica', 'Caatinga'],
  ['Artes', 'Quem pintou o "Abaporu"?', 'Tarsila do Amaral', 'Anita Malfatti', 'Candido Portinari', 'Di Cavalcanti'],
  ['Artes', 'Quem compôs a Nona Sinfonia, da "Ode à Alegria"?', 'Beethoven', 'Mozart', 'Bach', 'Chopin'],
  ['Educação física', 'Em que país nasceram os Jogos Olímpicos antigos?', 'Grécia', 'Itália', 'Egito', 'França'],
];

export const TIERS = [EASY, MEDIUM, HARD];

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// A dealer that never repeats a question until its tier runs out, across every match of one game instance.
export function createDealer(rng) {
  const decks = TIERS.map(() => []);
  return {
    // -> { category, text, options: [4 strings], answer: 0..3, tier }
    next(tier) {
      const t = Math.max(0, Math.min(TIERS.length - 1, tier | 0));
      if (decks[t].length === 0) decks[t] = shuffle(TIERS[t], rng);
      const [category, text, right, ...wrong] = decks[t].pop();
      const options = shuffle([right, ...wrong], rng);
      return { category, text, options, answer: options.indexOf(right), tier: t };
    },
  };
}
