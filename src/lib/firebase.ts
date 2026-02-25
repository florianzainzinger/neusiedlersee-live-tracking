import { initializeApp, getApps, getApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: "schrittezaehler-5faa2.firebaseapp.com",
  projectId: "schrittezaehler-5faa2",
  storageBucket: "schrittezaehler-5faa2.firebasestorage.app",
  messagingSenderId: "179325320490",
  appId: "1:179325320490:web:1bb81f01bcb3bd72ed3253"
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
const db = getFirestore(app);

export { app, db };
