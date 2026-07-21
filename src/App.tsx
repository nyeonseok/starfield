import StarfieldBackground from "./components/StarfieldBackground";
import "./app.css";

function App() {
  return (
    <>
      <StarfieldBackground />

      <main>
        <span className="title">Projectree</span>
        <span className="info">회의를 지식으로 변환하세요</span>
        <button className="start-button">Get Started</button>
      </main>
      <div className="eclipseBlur" />
    </>
  );
}

export default App;
