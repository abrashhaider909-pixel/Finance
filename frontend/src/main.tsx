// Must stay first: it cleans the address before any other code can read it.
import "./lib/billingThanksUrl";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { clearLegacyLicenceStorage } from "./lib/legacyLicence";
import "./index.css";

// One-time cleanup for everyone: the retired licence-key system left keys in the browser.
clearLegacyLicenceStorage();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
