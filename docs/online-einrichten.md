# Online-Übergabe einrichten (einmalig)

Die App legt Einladungen und Antworten verschlüsselt in Firestore ab. Der kostenlose Tarif „Spark“ genügt und braucht keine Zahlungsdaten.

1. [console.firebase.google.com](https://console.firebase.google.com) öffnen, mit einem Google-Konto anmelden, Projekt erstellen. Google Analytics ausschalten.
2. **Firestore Database** öffnen, **Datenbank erstellen**. Name `(default)` lassen, Standort `europe-west3` (Frankfurt), **Produktionsmodus**.
3. Im Reiter **Regeln** alles durch den Inhalt von `online/firestore.rules` ersetzen und **Veröffentlichen**.
4. Die **Projekt-ID** (Projekteinstellungen) in `online/config.json` eintragen und die App neu veröffentlichen. Sie ist kein Geheimnis. Ein leerer Eintrag schaltet die Online-Übergabe ab.

## Was die Regeln leisten

- Niemand kann Runden auflisten. Wer die zufällige Kennung aus dem Link nicht hat, findet nichts.
- Antworten lassen sich nur hinzufügen, nie ändern. Ändern und schließen kann eine Runde nur das Gerät, das sie angelegt hat.
- Gelöscht wird erst, wenn die Runde geschlossen ist.

## Grenzen

- Wer den Gruppenlink hat, kann sich als eine andere Person aus der Liste ausgeben. Kommen zwei verschiedene Antworten an, fragt die App nach.
- Die Projekt-ID ist öffentlich. Fremde könnten damit eigene Runden ablegen und das Tageskontingent verbrauchen. Kosten entstehen im Spark-Tarif nicht; die Übergabe pausiert dann bis zum nächsten Tag.
- Runden, deren Spieleabend nie beendet oder gelöscht wird, bleiben verschlüsselt liegen.

## Testen

`npm run test:unit` und `npm run test:e2e` nutzen einen Nachbau. Gegen den Firestore-Emulator mit den echten Regeln: Emulator starten, dann `AAG_FIRESTORE=http://127.0.0.1:8085` setzen.
