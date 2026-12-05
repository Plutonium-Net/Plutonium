import { Backdrop, PixelWipe } from "./components/Backdrop";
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
import { useThemeRotation } from "./hooks/useThemeRotation";

export default function App() {
  const { theme, wipe } = useThemeRotation();

  return (
    <>
      <Backdrop theme={theme} />
      <PixelWipe wipe={wipe} />
      <div className="wrap" id="top">
        <SiteNav theme={theme} />
        <main>
          <Hero theme={theme} />
          <Features theme={theme} />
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
