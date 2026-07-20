import { useState } from "react";
import StarfieldBackground from "./components/StarfieldBackground";
import { SpaceScene } from "./scene/SpaceScene";
import "./app.css";

function App() {
  const [started, setStarted] = useState(false);

  if (started) {
    return <SpaceScene />;
  }

  return (
    <>
      <StarfieldBackground />

      <main>
        <span className="title">Projectree</span>
        <span className="info">회의를 지식으로 변환하세요</span>
        <button className="start-button" onClick={() => setStarted(true)}>
          시작하기
        </button>
      </main>
    </>
  );
}

export default App;
