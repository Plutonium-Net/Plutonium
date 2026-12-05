import { Backdrop } from "./components/Backdrop";
import Engines from "./components/Engines";
import Faq from "./components/Faq";
import Features from "./components/Features";
import Footer from "./components/Footer";
import Hero from "./components/Hero";
import Personalise from "./components/Personalise";
import SiteNav from "./components/SiteNav";
import Stack from "./components/Stack";
import Sync from "./components/Sync";
import Team from "./components/Team";
import { THEME } from "./data/theme";

export default function App() {
  return (
    <>
      <Backdrop />
      <div className="wrap" id="top">
        <SiteNav theme={THEME} />
        <main>
          <Hero theme={THEME} />
          <Features theme={THEME} />
          <Engines />
          <Sync />
          <Personalise />
          <Team />
          <Stack />
          <Faq />
        </main>
        <Footer />
      </div>
    </>
  );
}
