import type { ReactNode } from "react";
import { Link } from "react-router";
import { waLink } from "@gk/core";
import { useSettings } from "../components/Layout";
import type { PublicSettings } from "../lib/api";
import { useHead } from "../lib/head";
import "./Legal.css";

/**
 * Páginas legais (LGPD e Código de Defesa do Consumidor). Regras de pagamento e cancelamento
 * decididas em 02/12/2026: sinal de 30%, saldo no dia do jogo, devolução do sinal se o cliente
 * cancelar até 24 h antes (prazo configurável no GK Admin), devolução sempre que a GK cancelar.
 * A versão abaixo é gravada em cada pedido no momento do aceite.
 */
export const LEGAL_VERSION = "2026-12-02";
const VERSION_LABEL = "2 de dezembro de 2026";

function Shell({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <article className="legal wrap">
      <header className="legal-head">
        <h1>{title}</h1>
        <p className="lead">{lead}</p>
        <p className="legal-version">Versão de {VERSION_LABEL}</p>
      </header>
      <div className="legal-body">{children}</div>
      <nav className="legal-nav" aria-label="Documentos legais">
        <Link to="/termos">Termos de serviço</Link>
        <Link to="/pagamentos">Pagamentos e cancelamento</Link>
        <Link to="/privacidade">Política de privacidade</Link>
        <Link to="/cookies">Política de cookies</Link>
        <Link to="/autorizacao">Autorização de imagem</Link>
      </nav>
    </article>
  );
}

/** Quem é o controlador e como falar com ele (só mostra o que está cadastrado). */
function Contact({ s }: { s: PublicSettings | null }) {
  const name = s?.legalName || s?.businessName || "GK Mídias";
  return (
    <ul>
      <li><strong>{name}</strong>{s?.legalDocument ? `, ${s.legalDocument}` : ""}</li>
      {s?.whatsapp && <li>WhatsApp: <a href={waLink(s.whatsapp, "Olá! Tenho uma dúvida sobre meus dados.")} target="_blank" rel="noopener noreferrer">{fmtPhone(s.whatsapp)}</a></li>}
      {s?.email && <li>E-mail: <a href={`mailto:${s.email}`}>{s.email}</a></li>}
      {s?.instagram && <li>Instagram: <a href={`https://instagram.com/${s.instagram.replace(/^@/, "")}`} target="_blank" rel="noopener noreferrer">@{s.instagram.replace(/^@/, "")}</a></li>}
    </ul>
  );
}
const fmtPhone = (d: string) => {
  const n = d.replace(/\D/g, "");
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : d;
};

export function Privacidade() {
  const s = useSettings();
  useHead({ title: "Política de privacidade", description: "Como a GK Mídias trata os dados de clientes, responsáveis e atletas, de acordo com a LGPD.", path: "/privacidade" });
  return (
    <Shell title="Política de privacidade" lead="Quais dados a GK Mídias usa, para quê, com quem compartilha, por quanto tempo guarda e como você exerce seus direitos, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).">
      <h2>1. Quem cuida dos seus dados</h2>
      <p>A controladora dos dados é a GK Mídias, que também responde como encarregada pelo tratamento de dados. Fale com a gente por:</p>
      <Contact s={s} />

      <h2>2. Quais dados usamos</h2>
      <ul>
        <li><strong>Agendamento:</strong> nome, WhatsApp, e-mail (opcional), dados do jogo (esporte, categoria, times, campeonato, local, endereço, data e horário), quantidade de atletas e observações que você escrever.</li>
        <li><strong>Autorização de imagem:</strong> nome, CPF, parentesco, e-mail e WhatsApp do responsável; nome, data de nascimento, time e número da camisa de cada atleta; data e hora do aceite, o navegador usado e o número de protocolo.</li>
        <li><strong>Pagamento:</strong> valor, data e situação de cada pagamento, e o comprovante que você enviar pelo WhatsApp. Não recebemos nem guardamos senha, cartão ou dados de acesso ao seu banco.</li>
        <li><strong>Imagens:</strong> fotos e vídeos feitos nos jogos que cobrimos.</li>
        <li><strong>Navegação:</strong> este site não usa cookies de rastreamento nem de publicidade (veja a <Link to="/cookies">Política de cookies</Link>). Os provedores de hospedagem registram dados técnicos de acesso, como endereço IP e horário, para segurança.</li>
      </ul>

      <h2>3. Para que usamos e com qual base legal</h2>
      <ul>
        <li><strong>Executar o serviço que você contratou</strong> (art. 7º, V): conferir a agenda, calcular o deslocamento, cobrar o sinal e o saldo, cobrir o jogo e entregar o material.</li>
        <li><strong>Cumprir obrigações legais</strong> (art. 7º, II): registros de pagamentos e documentos exigidos pela lei.</li>
        <li><strong>Usar a imagem dos atletas</strong>, com o consentimento do responsável (art. 7º, I, e art. 14 no caso de menores de idade), dado pelo termo de autorização de imagem.</li>
        <li><strong>Defender direitos</strong> (art. 7º, VI) e <strong>manter a segurança do site</strong> (art. 7º, IX), por exemplo para evitar pedidos falsos.</li>
      </ul>
      <p>Não vendemos dados pessoais e não os usamos para publicidade de terceiros.</p>

      <h2>4. Crianças e adolescentes</h2>
      <p>
        Imagens e dados de atletas menores de idade só são tratados com a autorização de um dos pais ou do responsável legal, no melhor interesse do atleta.
        A divulgação nas redes da GK depende de um consentimento separado, que pode ser retirado a qualquer momento. Fotos de atletas sem autorização não são publicadas.
      </p>

      <h2>5. Com quem compartilhamos</h2>
      <ul>
        <li><strong>Supabase</strong> (banco de dados e arquivos) e <strong>Vercel</strong> (hospedagem do site), com servidores nos Estados Unidos.</li>
        <li><strong>OpenRouteService</strong> (HeiGIT, Alemanha), que recebe só o endereço do jogo para calcular a distância do deslocamento.</li>
        <li><strong>WhatsApp</strong> (Meta), quando você conversa com a GK por lá.</li>
        <li><strong>Banlek</strong>, quando você compra fotos avulsas na plataforma dela, sob a política de privacidade da própria Banlek.</li>
        <li>Autoridades públicas, quando a lei exigir.</li>
      </ul>
      <p>
        Como alguns desses serviços ficam fora do Brasil, há transferência internacional de dados, necessária para prestar o serviço que você contratou (art. 33, IX, da LGPD).
      </p>

      <h2>6. Por quanto tempo guardamos</h2>
      <ul>
        <li><strong>Pedidos e pagamentos:</strong> por 5 anos depois do serviço, prazo para reclamações de consumo e para obrigações fiscais.</li>
        <li><strong>Autorizações de imagem:</strong> enquanto valerem e por 5 anos depois de retiradas ou encerradas, para comprovar o consentimento dado.</li>
        <li><strong>Fotos e vídeos publicados:</strong> enquanto a galeria estiver no site. Você pode pedir a retirada de uma foto a qualquer momento.</li>
      </ul>
      <p>Depois desses prazos, os dados são apagados ou anonimizados.</p>

      <h2>7. Seus direitos</h2>
      <p>Pelo art. 18 da LGPD, você pode pedir, a qualquer momento:</p>
      <ul>
        <li>confirmação de que tratamos seus dados e acesso a eles;</li>
        <li>correção de dados incompletos ou errados;</li>
        <li>anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desacordo com a lei;</li>
        <li>portabilidade dos dados;</li>
        <li>informação sobre com quem compartilhamos;</li>
        <li>eliminação dos dados tratados com consentimento e a retirada desse consentimento, como a autorização de imagem para divulgação;</li>
        <li>revisão de decisões tomadas só por meios automáticos (o site não toma decisões assim sobre você).</li>
      </ul>
      <p>
        Faça o pedido pelos contatos do item 1, informando seu nome e, se tiver, o código do pedido ou o protocolo da autorização. Podemos pedir uma confirmação de identidade antes de responder.
        Respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (<a href="https://www.gov.br/anpd" target="_blank" rel="noopener noreferrer">ANPD</a>).
      </p>

      <h2>8. Segurança</h2>
      <p>
        O site usa conexão criptografada (HTTPS). Só a equipe da GK, com login próprio, acessa os pedidos, e as regras de acesso ficam no próprio banco de dados.
        A página de cada pedido só abre com o link secreto enviado a você; não compartilhe esse link.
      </p>

      <h2>9. Mudanças nesta política</h2>
      <p>Quando esta política mudar, a data da versão no topo da página muda junto. Mudanças importantes são avisadas no site.</p>
    </Shell>
  );
}

export function Termos() {
  const s = useSettings();
  const hours = s?.cancelRefundHours ?? 24;
  useHead({ title: "Termos de serviço", description: "Regras de uso do site e de contratação das coberturas e produções da GK Mídias.", path: "/termos" });
  return (
    <Shell title="Termos de serviço" lead="As regras para usar este site e contratar coberturas, vídeos e artes da GK Mídias. Ao agendar, você confirma que leu e aceita estes termos.">
      <h2>1. Quem somos</h2>
      <p>A GK Mídias produz fotografia, vídeo e artes esportivas. Contatos:</p>
      <Contact s={s} />

      <h2>2. Serviços e valores</h2>
      <p>
        Os serviços e valores são os mostrados no site no momento do agendamento. Serviços marcados como sob orçamento têm o valor enviado pela GK antes de qualquer cobrança.
        O deslocamento é calculado pela distância até o local do jogo; quando não for possível calcular na hora, a GK informa o valor antes da confirmação.
      </p>

      <h2>3. Como funciona a contratação</h2>
      <ol>
        <li>Você envia a solicitação pelo site, com os dados do jogo, e aceita estes termos.</li>
        <li>A GK confere a agenda e aprova a data, ou avisa que não poderá atender.</li>
        <li>Com a data aprovada, você paga o sinal de 30% por Pix, no prazo mostrado na página do pedido. A data só fica garantida depois que a GK confirma o pagamento.</li>
        <li>O saldo de 70% é pago no dia do jogo.</li>
      </ol>
      <p>Regras completas em <Link to="/pagamentos">Pagamentos e cancelamento</Link>.</p>

      <h2>4. O que cabe ao contratante</h2>
      <ul>
        <li>Informar corretamente data, horário, local e endereço do jogo, e avisar a GK de qualquer mudança assim que souber.</li>
        <li>Verificar se o local ou a organização do campeonato permite a entrada e o trabalho da equipe da GK.</li>
        <li>Providenciar a autorização de imagem dos atletas menores de idade, assinada por um responsável na página de <Link to="/autorizacao">autorização de imagem</Link>.</li>
      </ul>

      <h2>5. Entrega</h2>
      <p>
        O material é entregue por link, no prazo combinado para cada serviço. O andamento aparece na página do pedido.
        Recomendamos baixar os arquivos assim que receber o link.
      </p>

      <h2>6. Direitos sobre as fotos e vídeos</h2>
      <p>
        As fotos, vídeos e artes são obras da GK Mídias, protegidas pela Lei de Direitos Autorais (Lei 9.610/1998).
        O contratante pode usá-los para fins pessoais e para divulgar o atleta ou o time, mantendo o crédito à GK sempre que possível. Outros usos comerciais precisam de autorização da GK.
        A GK só usa as imagens no portfólio e nas redes quando há autorização de imagem para divulgação.
      </p>

      <h2>7. Fotos avulsas na Banlek</h2>
      <p>A compra de fotos avulsas acontece na plataforma Banlek, com pagamento e regras da própria Banlek.</p>

      <h2>8. Cancelamento</h2>
      <p>
        Se você cancelar até {hours} horas antes do jogo, o sinal é devolvido. Depois disso, o sinal fica com a GK. Se a GK cancelar, o sinal é sempre devolvido.
        Detalhes em <Link to="/pagamentos">Pagamentos e cancelamento</Link>.
      </p>

      <h2>9. Privacidade</h2>
      <p>O uso de dados pessoais segue a <Link to="/privacidade">Política de privacidade</Link>.</p>

      <h2>10. Uso do site</h2>
      <p>
        Não é permitido enviar pedidos falsos, usar dados de outra pessoa sem autorização ou tentar acessar áreas restritas do site.
        Links para sites de terceiros, como WhatsApp, Instagram e Banlek, seguem as regras desses serviços.
      </p>

      <h2>11. Lei aplicável</h2>
      <p>
        Estes termos seguem a lei brasileira, incluindo o Código de Defesa do Consumidor. Qualquer conflito pode ser levado ao foro do domicílio do consumidor.
        Antes disso, fale com a GK: a maioria das questões se resolve por conversa.
      </p>
    </Shell>
  );
}

export function Pagamentos() {
  const s = useSettings();
  const hours = s?.cancelRefundHours ?? 24;
  useHead({ title: "Pagamentos e cancelamento", description: "Sinal de 30% por Pix, saldo no dia do jogo e regras de cancelamento e devolução da GK Mídias.", path: "/pagamentos" });
  return (
    <Shell title="Pagamentos e cancelamento" lead={`Sinal de 30% por Pix para garantir a data, saldo no dia do jogo e devolução do sinal se você cancelar até ${hours} horas antes.`}>
      <h2>Sinal</h2>
      <ul>
        <li>O sinal é de 30% do valor total do pedido e é abatido do total.</li>
        <li>Ele só é cobrado depois que a GK aprova a data. O Pix aparece na página do pedido, com o valor e o código do pedido já preenchidos.</li>
        <li>O Pix vai direto para a conta da GK Mídias. Depois de pagar, envie o comprovante pelo WhatsApp: a GK confere o extrato e confirma o pagamento na página do pedido.</li>
        <li>A data fica reservada pelo prazo mostrado na página do pedido. Sem o pagamento nesse prazo, a reserva é liberada para outros clientes.</li>
      </ul>

      <h2>Saldo</h2>
      <p>O saldo de 70% é pago no dia do jogo, pelo mesmo Pix da página do pedido.</p>

      <h2>Cancelamento pelo cliente</h2>
      <ul>
        <li><strong>Até {hours} horas antes do horário do jogo:</strong> o sinal é devolvido integralmente.</li>
        <li><strong>Com menos de {hours} horas, ou se o jogo acontecer sem aviso de cancelamento:</strong> o sinal não é devolvido, porque a data ficou reservada e a GK deixou de atender outros clientes.</li>
        <li>O prazo exato aparece na página do seu pedido. Para cancelar, use o botão <strong>Pedir cancelamento</strong> nessa página ou fale com a GK pelo WhatsApp; vale o horário da mensagem.</li>
      </ul>

      <h2>Cancelamento pela GK</h2>
      <p>Se a GK precisar cancelar, o sinal é devolvido integralmente, ou, se você preferir, a GK combina outra data com você.</p>

      <h2>Mudança de data ou horário</h2>
      <p>Fale com a GK assim que souber. A troca depende de agenda livre na nova data.</p>

      <h2>Como é feita a devolução</h2>
      <p>Por Pix, para a mesma conta que fez o pagamento, em até 7 dias depois do cancelamento.</p>

      <h2>Dúvidas</h2>
      <Contact s={s} />
    </Shell>
  );
}

export function Cookies() {
  useHead({ title: "Política de cookies", description: "O site da GK Mídias não usa cookies de rastreamento nem de publicidade.", path: "/cookies" });
  return (
    <Shell title="Política de cookies" lead="Este site não usa cookies de rastreamento, de análise de audiência nem de publicidade.">
      <h2>O que o site guarda no seu navegador</h2>
      <ul>
        <li><strong>Aviso de cookies:</strong> lembramos que você já viu o aviso, para não mostrá-lo de novo. Fica no armazenamento local do navegador e não identifica você.</li>
        <li><strong>GK Admin:</strong> o painel da equipe guarda a sessão de login de quem é da GK. Clientes não usam esse painel.</li>
      </ul>
      <p>Esse armazenamento é necessário para o site funcionar e não é compartilhado com ninguém.</p>

      <h2>O que o site não usa</h2>
      <ul>
        <li>Google Analytics, Meta Pixel ou qualquer ferramenta de medição de audiência.</li>
        <li>Anúncios ou cookies de publicidade.</li>
        <li>Fontes ou scripts carregados de outros sites: as fontes ficam hospedadas no próprio site.</li>
      </ul>

      <h2>Sites de terceiros</h2>
      <p>Ao abrir links para WhatsApp, Instagram ou Banlek, esses serviços podem usar cookies próprios, conforme as políticas deles.</p>

      <h2>Como apagar</h2>
      <p>Você pode apagar o armazenamento do site nas configurações do navegador, em "dados de sites". O único efeito é o aviso de cookies aparecer de novo.</p>

      <h2>Mudanças</h2>
      <p>Se um dia o site passar a usar ferramentas que dependam de consentimento, ele vai pedir sua permissão antes, e esta página será atualizada.</p>
    </Shell>
  );
}
