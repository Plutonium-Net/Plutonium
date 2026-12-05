import { LINKS } from "../data/content";
import CardNav from "./reactbits/CardNav";

const ITEMS = [
  {
    label: "Explore",
    description: "The browser shell and the pieces that make it.",
    links: [
      { label: "What's inside", href: "#features" },
      { label: "Proxy engines", href: "#proxy" },
      { label: "Cloud sync", href: "#sync" },
    ],
  },
  {
    label: "Community",
    description: "Who builds it, and where to ask.",
    links: [
      { label: "The team", href: "#team" },
      { label: "Technology", href: "#stack" },
      { label: "Questions", href: "#faq" },
    ],
  },
  {
    label: "Elsewhere",
    description: "Source, conversation and the live app.",
    links: [
      { label: "GitHub", href: LINKS.github },
      { label: "Discord", href: LINKS.discord },
      { label: "plutoniumnet.work", href: LINKS.app },
    ],
  },
];

function SiteLink({ href, children, ...rest }) {
  const external = typeof href === "string" && /^https?:/i.test(href);
  return (
    <a
      href={href}
      {...rest}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : null)}
    >
      {children}
    </a>
  );
}

export default function SiteNav({ theme }) {
  return (
    <div className="site-nav">
      <CardNav
        logo={
          <>
            <img src={theme.logo} alt="" draggable={false} />
            <span className="card-nav__wordmark">Plutonium Network</span>
          </>
        }
        logoAlt="Plutonium Network home"
        logoHref="#top"
        items={ITEMS}
        cta={{ label: "Open Plutonium", href: LINKS.app }}
        theme="dark"
        surface="glass"
        accentColor={theme.hex}
        maxWidth={920}
        cardHeight={164}
        cardEffect="rise"
        stagger={0.1}
        bounce={0.24}
        openOn="click"
        linkComponent={SiteLink}
        ariaLabel="Plutonium site sections"
      />
    </div>
  );
}
