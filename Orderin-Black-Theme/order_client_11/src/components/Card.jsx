// src/components/Card.js
import React from "react";
import { activateOnKey } from "../utils/a11y";

export default function Card({ title, onClick }) {
  return (
    <div role="button" tabIndex={0} onKeyDown={activateOnKey} className="card" onClick={onClick}>
      <h3>{title}</h3>
    </div>
  );
}
