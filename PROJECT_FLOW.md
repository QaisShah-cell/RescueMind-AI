# RescueMind AI: How It Works

RescueMind helps Rescue 1122 in Lahore. When someone reports an emergency, the **AI decides who goes, which road to take, and which hospital to use**.

---

## 1. The Big Picture

```mermaid
flowchart LR
    A["🙋 Citizen reports<br/>an emergency"] --> B["🧠 AI makes<br/>a plan"]
    B --> C["🚒 Rescue team<br/>goes to the place"]
    C --> D["🚑 Ambulance takes<br/>injured people"]
    D --> E["🏥 Hospital<br/>gives a bed"]
```

---

## 2. Reporting an Emergency

```mermaid
flowchart TD
    A["Citizen opens the website"] --> B["Chooses emergency type<br/>Fire, Flood, Accident..."]
    B --> C["Puts a pin on the map"]
    C --> D["Answers easy questions<br/>How many are injured?"]
    D --> E["Presses SOS"]
    E --> F["Gets a Tracking ID<br/>like RM-7K49P"]
    F --> G["Watches help coming<br/>on the tracking page"]
```

---

## 3. How the AI Makes a Plan

```mermaid
flowchart TD
    A["New emergency"] --> B["1. How serious is it?<br/>Gives a priority score"]
    B --> C["2. How many are injured?<br/>Critical, serious, minor"]
    C --> D["3. Which team is best?<br/>Right skills and closest"]
    D --> E["4. Which road is fastest?<br/>A* search finds it"]
    E --> F["5. Which hospital has beds?"]
    F --> G["6. How many ambulances?"]
    G --> H["✅ Plan is ready"]
```

---

## 4. When a Road Gets Blocked

```mermaid
flowchart TD
    A["🚧 A road is blocked"] --> B{"Is it the last road<br/>to the emergency?"}
    B -- Yes --> C["❌ Not allowed<br/>people would be cut off"]
    B -- No --> D["Road is closed"]
    D --> E["AI finds a new road"]
    E --> F{"Is another team<br/>much faster now?"}
    F -- No --> G["Same team takes<br/>the new road"]
    F -- Yes --> H["Faster team is sent"]
    G --> I["📝 Change is written<br/>in the log"]
    H --> I
```

---

## 5. At the Emergency Place (Triage)

```mermaid
flowchart TD
    A["Before arrival:<br/>AI only guesses the injuries"] --> B["Team reaches the place"]
    B --> C["Team counts the real injuries"]
    C --> D["Presses Confirm Triage"]
    D --> E["AI updates the plan"]
    E --> F["Correct number of<br/>ambulances and beds"]
```

---

## 6. Taking Patients to Hospital

```mermaid
flowchart TD
    A["🚑 Ambulance picks up patients<br/>2 per trip"] --> B["Takes them to the hospital"]
    B --> C{"Free bed?"}
    C -- Yes --> D["Patient admitted"]
    C -- No --> E["Patient waits for a bed"]
    E --> F["Hospital discharges<br/>recovered patients"]
    F --> D
    D --> G{"Everyone safe?"}
    G -- Yes --> H["✅ Emergency closed"]
    G -- No --> A
```

---

## 7. Who Can Do What

```mermaid
flowchart LR
    A["🙋 Citizen"] --> A1["Report emergency<br/>Track it"]
    B["🏥 Hospital"] --> B1["Update its own beds"]
    C["🚒 Coordinator"] --> C1["Manage emergencies,<br/>teams and roads"]
    D["👑 Admin"] --> D1["Everything, plus<br/>reset and passwords"]
```

---

## 8. Safe Login

```mermaid
flowchart TD
    A["User types password"] --> B{"Correct?"}
    B -- Yes --> C["✅ Logged in<br/>for 8 hours"]
    B -- No --> D{"5 wrong tries?"}
    D -- No --> A
    D -- Yes --> E["🔒 Locked for 15 minutes"]
```
