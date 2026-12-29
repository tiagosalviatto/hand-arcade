// Question bank of Office Quizz. Pure data plus a picker: randomness only from the rng passed in.
// Each entry is [category, question, right answer, wrong, wrong, wrong]; the options are shuffled when asked.
// Keep questions under ~95 characters and options under ~26: they must be read at a glance from two metres away.
// Avoid facts that expire (records, office holders, versions, prices).

const E = 'Escritório';
const X = 'Excel & cia.';
const C = 'Corporativês';
const T = 'Tecnologia';
const G = 'Conhecimentos gerais';
const B = 'Brasil';
const N = 'Negócios';
const L = 'Raciocínio';

// ---- round 1: everybody knows, the fastest hand wins
const EASY = [
  [X, 'Qual atalho copia o que está selecionado no Windows?', 'Ctrl + C', 'Ctrl + V', 'Ctrl + X', 'Ctrl + Z'],
  [X, 'Qual atalho desfaz a última besteira que você fez?', 'Ctrl + Z', 'Ctrl + D', 'Ctrl + B', 'Ctrl + P'],
  [X, 'No Excel, toda fórmula começa com qual sinal?', '=', '#', '@', '%'],
  [X, 'Qual função do Excel soma um intervalo de células?', 'SOMA', 'MÉDIA', 'CONT.SE', 'PROCV'],
  [X, 'Qual atalho abre a janela de impressão?', 'Ctrl + P', 'Ctrl + I', 'Ctrl + S', 'Ctrl + O'],
  [E, 'No e-mail, quem está em cópia oculta fica em qual campo?', 'Cco', 'Cc', 'Para', 'Assunto'],
  [E, 'Qual destes grampeia papel?', 'Grampeador', 'Perfurador', 'Extrator', 'Estilete'],
  [E, 'Qual é a cor do post-it mais clássico?', 'Amarelo', 'Roxo', 'Preto', 'Marrom'],
  [E, 'O que significa a sigla RH?', 'Recursos Humanos', 'Relações de Hora', 'Registro de Hábitos', 'Rede Hierárquica'],
  [E, 'O que significa a sigla TI?', 'Tecnologia da Informação', 'Trabalho Interno', 'Técnica Industrial', 'Time Integrado'],
  [E, 'Folha A4 dobrada ao meio vira qual tamanho?', 'A5', 'A3', 'A2', 'A8'],
  [C, '"Home office" é trabalhar de onde?', 'De casa', 'Do cliente', 'Da matriz', 'Do refeitório'],
  [C, 'No escritório, "call" é o quê?', 'Uma reunião por chamada', 'Um tipo de café', 'Um relatório', 'Uma planilha'],
  [C, '"Deadline" é o quê?', 'O prazo final', 'A fila do almoço', 'O fim do contrato', 'A linha de produção'],
  [C, '"Feedback" é o quê?', 'Retorno sobre o trabalho', 'Dor nas costas', 'Lanche da tarde', 'Cópia de segurança'],
  [C, '"Coffee break" é o quê?', 'Pausa para o café', 'Café derramado', 'Máquina quebrada', 'Café da manhã'],
  [T, 'Qual destes é um navegador de internet?', 'Firefox', 'Word', 'Outlook', 'Photoshop'],
  [T, 'O que se usa para conectar o notebook à internet sem fio?', 'Wi-Fi', 'HDMI', 'VGA', 'USB'],
  [T, 'Quantos bits tem um byte?', '8', '4', '10', '16'],
  [T, 'Qual destes é um dispositivo de entrada?', 'Teclado', 'Monitor', 'Impressora', 'Caixa de som'],
  [T, 'Um arquivo que termina em .xlsx abre em qual programa?', 'Excel', 'Word', 'PowerPoint', 'Paint'],
  [G, 'Quantos dias tem um ano bissexto?', '366', '365', '364', '360'],
  [G, 'Qual planeta é conhecido como planeta vermelho?', 'Marte', 'Vênus', 'Júpiter', 'Saturno'],
  [G, 'Qual é o maior oceano do mundo?', 'Pacífico', 'Atlântico', 'Índico', 'Ártico'],
  [G, 'Quantos jogadores um time de futebol põe em campo?', '11', '10', '9', '12'],
  [G, 'A que temperatura a água ferve ao nível do mar?', '100 °C', '90 °C', '80 °C', '120 °C'],
  [G, 'Quem pintou a Mona Lisa?', 'Leonardo da Vinci', 'Van Gogh', 'Picasso', 'Michelangelo'],
  [G, 'Em qual país ficam as pirâmides de Gizé?', 'Egito', 'México', 'Peru', 'Grécia'],
  [B, 'Qual é a capital do Brasil?', 'Brasília', 'Rio de Janeiro', 'São Paulo', 'Salvador'],
  [B, 'O pão de queijo é tradição de qual estado?', 'Minas Gerais', 'Amazonas', 'Ceará', 'Paraná'],
  [B, 'Em que dia se comemora a Independência do Brasil?', '7 de setembro', '15 de novembro', '21 de abril', '12 de outubro'],
  [B, 'Em qual cidade fica o Cristo Redentor?', 'Rio de Janeiro', 'Salvador', 'Recife', 'Florianópolis'],
  [B, 'Quando é o Dia do Trabalho no Brasil?', '1º de maio', '1º de abril', '2 de novembro', '25 de janeiro'],
  [L, 'Uma reunião das 14h15 às 15h durou quanto?', '45 minutos', '30 minutos', '1 hora', '1h15'],
  [L, 'Qual é o próximo número: 2, 4, 6, 8…?', '10', '9', '12', '16'],
  [L, 'Quanto é metade de uma dúzia?', '6', '12', '5', '8'],
];

// ---- round 2: needs a second of thought
const MEDIUM = [
  [X, 'No Excel, qual tecla trava a referência com $?', 'F4', 'F1', 'F7', 'F12'],
  [X, 'Qual erro o Excel mostra ao dividir por zero?', '#DIV/0!', '#N/D', '#REF!', '#NOME?'],
  [X, 'Qual função procura um valor na primeira coluna da tabela?', 'PROCV', 'PROCH', 'SOMASE', 'CONCAT'],
  [X, 'Qual função conta só as células que atendem a um critério?', 'CONT.SE', 'SOMASE', 'CONT.NÚM', 'MÉDIA'],
  [X, 'Qual atalho do Windows bloqueia a tela?', 'Win + L', 'Win + D', 'Win + E', 'Alt + F4'],
  [X, 'Qual atalho do Windows mostra a área de trabalho?', 'Win + D', 'Win + L', 'Win + P', 'Ctrl + D'],
  [X, 'A célula ##### no Excel quase sempre quer dizer o quê?', 'Coluna estreita demais', 'Fórmula errada', 'Arquivo corrompido', 'Célula protegida'],
  [C, 'O que significa ASAP?', 'O mais rápido possível', 'Assunto a pautar', 'Aprovado sem alteração', 'Aviso ao pessoal'],
  [C, 'O que é um KPI?', 'Indicador de desempenho', 'Plano de internet', 'Tipo de contrato', 'Protocolo interno'],
  [C, 'O que é "onboarding"?', 'Integração de quem chega', 'Viagem a trabalho', 'Reunião de diretoria', 'Desligamento'],
  [C, '"Brainstorming" é o quê?', 'Chuva de ideias', 'Crise de estresse', 'Teste de QI', 'Queda do sistema'],
  [C, 'O que é o "budget" de um projeto?', 'O orçamento', 'O prazo', 'A equipe', 'O risco'],
  [C, 'O que significa FYI num e-mail?', 'Para sua informação', 'Faça isso já', 'Fim do expediente', 'Favor imprimir'],
  [C, 'Uma reunião "one-on-one" tem quantas pessoas?', '2', '1', '3', '11'],
  [N, 'O que a sigla CEO indica?', 'Diretor executivo', 'Chefe de estoque', 'Contador externo', 'Consultor de RH'],
  [N, 'Lucro é o que sobra da receita depois de tirar o quê?', 'Os custos e despesas', 'Os clientes', 'O estoque', 'Só os impostos'],
  [N, 'B2B é a venda de quem para quem?', 'Empresa para empresa', 'Empresa para consumidor', 'Banco para banco', 'Pessoa para pessoa'],
  [N, 'O que é ROI?', 'Retorno sobre investimento', 'Registro de operação', 'Risco operacional', 'Receita interna'],
  [N, 'O CNPJ identifica o quê?', 'Uma empresa', 'Uma pessoa física', 'Um veículo', 'Um imóvel'],
  [T, 'O "www" dos sites significa o quê?', 'World Wide Web', 'Web World Wire', 'Wide Web Work', 'World Web Wireless'],
  [T, 'Qual destes é um sistema operacional?', 'Linux', 'Python', 'Oracle', 'Chrome'],
  [T, 'Mensagem falsa para roubar sua senha se chama…', 'Phishing', 'Streaming', 'Backup', 'Firewall'],
  [T, 'Qual destes tamanhos de arquivo é o maior?', '1 TB', '900 GB', '5.000 MB', '1 GB'],
  [G, 'Qual é a capital da Austrália?', 'Camberra', 'Sydney', 'Melbourne', 'Perth'],
  [G, 'Qual é o símbolo químico do ouro?', 'Au', 'Ag', 'Ou', 'Fe'],
  [G, 'Quantos ossos tem um adulto, em média?', '206', '106', '306', '406'],
  [G, 'Em que ano o homem pisou na Lua pela primeira vez?', '1969', '1959', '1975', '1982'],
  [B, 'Qual é o maior estado do Brasil em área?', 'Amazonas', 'Pará', 'Mato Grosso', 'Bahia'],
  [B, 'Quem escreveu "Dom Casmurro"?', 'Machado de Assis', 'José de Alencar', 'Jorge Amado', 'Graciliano Ramos'],
  [B, 'Em que ano começou a circular o Real?', '1994', '1988', '1990', '2000'],
  [L, 'Um produto de R$ 200 com 15% de desconto sai por…', 'R$ 170', 'R$ 185', 'R$ 180', 'R$ 175'],
  [L, 'Qual é o próximo número: 1, 4, 9, 16…?', '25', '20', '24', '32'],
  [L, 'Se hoje é quarta, que dia será daqui a 10 dias?', 'Sábado', 'Sexta', 'Domingo', 'Segunda'],
];

// ---- round 3: the pressing hand hesitates
const HARD = [
  [X, 'Qual função do Excel traz o texto da esquerda da célula?', 'ESQUERDA', 'EXT.TEXTO', 'ARRUMAR', 'LOCALIZAR'],
  [X, 'No Excel, qual atalho insere a data de hoje?', 'Ctrl + ;', 'Ctrl + D', 'Ctrl + H', 'Ctrl + ='],
  [X, 'Qual função remove espaços sobrando num texto?', 'ARRUMAR', 'SUBSTITUIR', 'MUDAR', 'TIRAR'],
  [X, 'Qual é a última coluna de uma planilha do Excel atual?', 'XFD', 'ZZZ', 'IV', 'AZ'],
  [X, 'Qual função faz dupla com CORRESP para buscar valores?', 'ÍNDICE', 'SOMA', 'SE', 'HOJE'],
  [C, 'Em português, a matriz SWOT também é chamada de matriz…', 'FOFA', 'META', 'FOCO', 'PDCA'],
  [C, 'No ciclo PDCA, a letra C é de…', 'Checar', 'Criar', 'Comprar', 'Concluir'],
  [C, 'No Scrum, a reunião diária dura no máximo…', '15 minutos', '30 minutos', '45 minutos', '1 hora'],
  [C, 'O que é "churn"?', 'Perda de clientes', 'Lucro líquido', 'Custo de frete', 'Meta de vendas'],
  [C, 'Na metodologia SMART de metas, o M é de…', 'Mensurável', 'Motivadora', 'Mínima', 'Mensal'],
  [N, 'EBITDA é o lucro antes de juros, impostos e…', 'Depreciação e amortização', 'Salários e bônus', 'Fretes e seguros', 'Vendas e estornos'],
  [N, 'Produto de R$ 80 vendido por R$ 100: qual a margem sobre a venda?', '20%', '25%', '80%', '15%'],
  [N, 'No Kanban, limitar o "WIP" é limitar o quê?', 'Trabalho em andamento', 'Pessoas no time', 'Horas extras', 'Gastos do mês'],
  [N, 'Em qual país surgiu o sistema Just in Time?', 'Japão', 'Coreia do Sul', 'China', 'Alemanha'],
  [N, 'Pareto: 80% dos resultados costumam vir de quanto das causas?', '20%', '50%', '10%', '40%'],
  [T, 'Na web, qual código indica "página não encontrada"?', '404', '500', '200', '301'],
  [T, 'O que significa a sigla PDF?', 'Portable Document Format', 'Print Data File', 'Public Document File', 'Page Design Format'],
  [T, 'Qual linguagem serve para consultar bancos de dados?', 'SQL', 'HTML', 'CSS', 'XML'],
  [T, 'Qual porta de rede é a padrão do HTTPS?', '443', '80', '21', '25'],
  [T, 'Quanto é 1010 em binário, no nosso sistema decimal?', '10', '8', '12', '20'],
  [T, 'O nome Python, da linguagem, homenageia o quê?', 'O grupo Monty Python', 'A cobra píton', 'Um deus grego', 'Um professor'],
  [G, 'Qual é o menor país do mundo?', 'Vaticano', 'Mônaco', 'Malta', 'San Marino'],
  [G, 'Qual destes países NÃO faz fronteira com o Brasil?', 'Equador', 'Bolívia', 'Suriname', 'Peru'],
  [G, 'Quantos corações tem um polvo?', '3', '1', '2', '8'],
  [G, 'Em que cidade fica a sede da ONU?', 'Nova York', 'Genebra', 'Paris', 'Washington'],
  [G, 'Quem formulou a teoria da relatividade?', 'Albert Einstein', 'Isaac Newton', 'Galileu Galilei', 'Niels Bohr'],
  [B, 'Qual foi a primeira capital do Brasil?', 'Salvador', 'Rio de Janeiro', 'Olinda', 'São Vicente'],
  [B, 'Em que ano foi inaugurada Brasília?', '1960', '1950', '1955', '1970'],
  [B, 'A CLT foi criada no governo de quem?', 'Getúlio Vargas', 'Juscelino Kubitschek', 'João Goulart', 'Eurico Dutra'],
  [L, 'Preço sobe 10% e depois cai 10%. No fim, ele ficou…', '1% menor', 'Igual', '1% maior', '10% menor'],
  [L, '5 máquinas fazem 5 peças em 5 min. 100 fazem 100 em…', '5 min', '100 min', '20 min', '1 min'],
  [L, 'Qual é o próximo número: 1, 1, 2, 3, 5, 8…?', '13', '11', '12', '16'],
  [L, 'Quantos apertos de mão dão 5 pessoas, todas entre si?', '10', '20', '25', '5'],
];

// ---- the final question: one shot, everything at stake
const FINAL = [
  [G, 'Qual destes elementos é líquido à temperatura ambiente?', 'Mercúrio', 'Chumbo', 'Sódio', 'Estanho'],
  [G, 'Qual é o maior deserto do mundo, contando os gelados?', 'Antártico', 'Saara', 'Gobi', 'Atacama'],
  [G, 'Em que ano caiu o Muro de Berlim?', '1989', '1985', '1991', '1979'],
  [G, 'Qual planeta gira tão devagar que seu dia passa do seu ano?', 'Vênus', 'Júpiter', 'Marte', 'Netuno'],
  [B, 'Qual é o ponto mais alto do Brasil?', 'Pico da Neblina', 'Pico da Bandeira', 'Monte Roraima', 'Pedra da Mina'],
  [B, 'Quem compôs a música do Hino Nacional Brasileiro?', 'Francisco Manuel da Silva', 'Osório Duque-Estrada', 'Villa-Lobos', 'Carlos Gomes'],
  [T, 'Quem é considerada a primeira programadora da história?', 'Ada Lovelace', 'Grace Hopper', 'Marie Curie', 'Hedy Lamarr'],
  [T, 'O arroba do e-mail foi escolhido em 1971 por quem?', 'Ray Tomlinson', 'Bill Gates', 'Tim Berners-Lee', 'Steve Jobs'],
  [X, 'Quantas linhas tem uma planilha do Excel atual?', '1.048.576', '65.536', '1.000.000', '100.000'],
  [E, 'O post-it nasceu graças a um fracasso. Qual?', 'Uma cola fraca demais', 'Um papel torto', 'Uma tinta que sumia', 'Um caderno sem capa'],
  [N, 'Quem escreveu "A Riqueza das Nações"?', 'Adam Smith', 'Karl Marx', 'John Keynes', 'David Ricardo'],
  [L, 'Taco e bola custam R$ 1,10. O taco custa R$ 1 a mais. E a bola?', 'R$ 0,05', 'R$ 0,10', 'R$ 0,15', 'R$ 0,01'],
  [L, 'Uma planta dobra todo dia e cobre o lago no dia 30. Metade, no…', 'Dia 29', 'Dia 15', 'Dia 25', 'Dia 20'],
  [L, 'Quantas vezes o algarismo 9 aparece de 1 a 100?', '20', '10', '11', '19'],
];

export const TIERS = [EASY, MEDIUM, HARD, FINAL];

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
