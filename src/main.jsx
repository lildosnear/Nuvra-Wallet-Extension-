import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './styles/global.css'

// Same build, two homes: the extension popup (fixed 375x600)
// and the hosted web version testers open from a link on their
// phones. The web class lets global.css drop the popup size
// and fill the phone screen; the extension is untouched.
if (window.location.protocol !== 'chrome-extension:') {
  document.documentElement.classList.add('nuvra-web')
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
