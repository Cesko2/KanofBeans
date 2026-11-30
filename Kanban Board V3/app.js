import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { IndexeddbPersistence } from "y-indexeddb";

const WEBSOCKET_URL =
window.location.hostname === "localhost"
? "ws://localhost:1234"
: `ws://${window.location.hostname}:1234`;

const AUTH_URL = `http://${window.location.hostname}:3000`;
const authToken = localStorage.getItem("authToken");

if (!authToken) {
    window.location.href = "/auth.html";
}

function decodeToken(token) {
    const encodedPayload = token.split(".")[1];
    const base64Payload = encodedPayload
        .replace(/-/g, "+")
        .replace(/_/g, "/");

    return JSON.parse(atob(base64Payload));
}

const currentUser = decodeToken(authToken);
const currentUserId = Number(currentUser.id);
const ROOT_ROOM = `kanban-board-registry-${currentUserId}`;

const boardMenuView = document.getElementById("board-menu-view");
const boardView = document.getElementById("board-view");
const boardList = document.getElementById("board-list");

const createBoardButton = document.getElementById(
    "create-board-button"
);

const backToBoardsButton = document.getElementById(
    "back-to-boards"
);

const boardTitle = document.getElementById("board-title");
const todoForm = document.getElementById("todo-form");
const todoInput = document.getElementById("todo-input");
const todoColor = document.getElementById("todo-color");
const todoDue = document.getElementById("todo-due"); // due date input 
const connectionStatus = document.getElementById("connection-status");
const onlineUsers = document.getElementById("online-users");
const shareBoardButton = document.getElementById("share-board-button");
const lanesContainer = document.getElementById("lanes");

function getLanes() {
  return document.querySelectorAll(".swim-lane");
}

const colors = [
    { name: "Red", value: "#ef4444" },
{ name: "Yellow", value: "#facc15" },
{ name: "Blue", value: "#3b82f6" },
{ name: "Green", value: "#22c55e" },
{ name: "Purple", value: "#a855f7" },
{ name: "Orange", value: "#f97316" },
{ name: "Pink", value: "#ec4899" },
{ name: "Gray", value: "#9ca3af" },
{ name: "White", value: "#ffffff" }
];

let currentBoardId = null;
let boardDoc = null;
let boardProvider = null;
let offlineProvider = null;

let activeMenu = null;
let draggedTaskId = null;


const openDescriptions = new Set(); // const for descriptions 

const boardRoles = new Map(); // Role for the Board 
const boardOwners = new Map() // usernames of the boards owner

const rootDoc = new Y.Doc();

const rootProvider = new HocuspocusProvider({
  url: WEBSOCKET_URL,
  name: ROOT_ROOM,
  document: rootDoc,
  token: authToken,

  onAuthenticationFailed() {
    connectionStatus.innerText = "Authentication Failed";
  }
});

const boardRegistry = rootDoc.getMap("boards");


//connection status : connected, conncecting, disconnected 
const providerStatus = new Map();
const providerWaiting = new Map(); // amount of changes 

let wentOffline = false;
let offlineTimer = null; // waits 1 sec before going offline 
let onlineTimer = null; // keep back online message for 3 secs 
let syncingShown = false; // for showing when reconnected 
let syncingTimer = null; // keeps reconnected on for longer 


// follow board connection or board list if board not open 
function getActiveProvider(){
    return boardProvider || rootProvider;
}

// changes the status text & color 
function setStatus(text, style){
    connectionStatus.innerText = text;
    connectionStatus.classList.toggle("offline", style === "offline");
    connectionStatus.classList.toggle("online", style === "online");
    connectionStatus.classList.toggle("syncing", style === "syncing");
}

// Updates connection status to what it should be 
function updateConnectionStatus(){
    const provider = getActiveProvider();
    const isConnected = providerStatus.get(provider) === "connected";
    const waiting = providerWaiting.get(provider) || 0;

    // This is for if user is not connected 
    if(!isConnected){
        if(!wentOffline){
            setStatus("Connecting...");
             
            if(!offlineTimer){
                offlineTimer = setTimeout(() => {
                    offlineTimer = null;

                    if(providerStatus.get(getActiveProvider()) !== "connected"){
                        wentOffline = true;
                        updateConnectionStatus();
                    }
                }, 1000);
            }
            return;
    }
    // the offline plus the changes that were made 
    clearTimeout(onlineTimer);
    syncingShown = false;
    clearTimeout(syncingTimer);
    syncingTimer = null;
    setStatus("Offline - Changes will sync when you reconnect" + (waiting > 0 ? ` ${waiting} change${waiting === 1 ? "" : "s"} waiting` : ""), "offline");
    return;
}

  // clear offline timer if connection comes back quick
  clearTimeout(offlineTimer);
  offlineTimer = null;

  // wasnt offline 
    if(!wentOffline){
        if(!onlineTimer){
            setStatus("Connected");
        }
        return;
    }


    // Starts ther syncing timer after reconnecting 
    if(!syncingShown){
        syncingShown = true;
        syncingTimer = setTimeout(() => {

                syncingTimer = null;
                updateConnectionStatus();
        }, 1500);
    }
    // Keeps showing reconnected while changes waiting or the 1.5 secs arent done yet
    if(waiting > 0 || syncingTimer){
        setStatus(waiting > 0 ? `Reconnected - syncing ${waiting} change${waiting === 1 ? "" : "s"}...`: "Reconnected - syncing...", "syncing");
        return;
    }
    // reset for next time its offline 
    syncingShown = false;

    // once synced 
    wentOffline = false;
    setStatus("Back Online -> All changes synced", "online");

    // 3 seconds it waits to go back to plain text 
    clearTimeout(onlineTimer);
    onlineTimer = setTimeout(() => {
        onlineTimer = null;
        updateConnectionStatus();
    }, 3000);

}

// Track the connection and update status once changed 
function trackConnection(provider){
    providerStatus.set(provider, "connecting");
    providerWaiting.set(provider, 0);

    //The status when the websocket connects 
    provider.on("status", ({status}) => {
        providerStatus.set(provider, status);

        if(provider === getActiveProvider()){
            updateConnectionStatus();
        }
    });

    //The unsynced changes that have not yet been confirmed 
    provider.on("unsyncedChanges", ({number}) => {
        providerWaiting.set(provider, number);

        if(provider === getActiveProvider()){
            updateConnectionStatus();
        }
    });
}
// start tracking as soon as page loads 
trackConnection(rootProvider);


async function loadAccessibleBoards() {
    const response = await fetch(`${AUTH_URL}/boards`, {
        headers: {
            "Authorization": `Bearer ${authToken}`
        }
    });

    if (!response.ok) {
        return;
    }

    const data = await response.json();

    data.boards.forEach((board) => {
        boardRoles.set(board.boardId, board.role);  // What roles 
        boardOwners.set(board.boardId, board.ownerName); // who owns it 

        if (!boardRegistry.has(board.boardId)) {
            boardRegistry.set(board.boardId, {
                name: board.name
            });
        }
    });

    // Severs list has all the right boards , if there are any in personal list then delete them , eg. shared boards may have been deleteed by owner 
    const allowedIds = new Set(data.boards.map((board) => board.boardId));

    Array.from(boardRegistry.keys()).forEach((boardId) => {
        if (!allowedIds.has(boardId)){
            boardRegistry.delete(boardId);
            boardRoles.delete(boardId);
            boardOwners.delete(boardId);
        }
    });


    // redo boards incase boards labels  dont show who owns it 
    if(boardView.classList.contains("hidden")){
        renderBoardMenu();
    }

}

boardRegistry.observe(() => {
    if (boardView.classList.contains("hidden")) {
        renderBoardMenu();
    }
});

function createId() {
    if (crypto.randomUUID) {
        return crypto.randomUUID();
    }

    return `${Date.now()}-${Math.random()}`;
}

function closeActiveMenu() {
    if (activeMenu) {
        activeMenu.remove();
        activeMenu = null;
    }
}

async function createNewBoard() {
    const name = prompt("Enter a name for the new board:");

    if (!name || name.trim() === "") {
        return;
    }

    const boardId = createId();

    const response = await fetch(`${AUTH_URL}/boards`, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${authToken}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            boardId,
            name: name.trim()
        })
    });

    if (!response.ok) {
        alert("The board could not be created. Please log in again.");
        return;
    }

    boardRoles.set(boardId, "owner"); // Sets you as owner once created


    boardRegistry.set(boardId, {
        name: name.trim()
    });
    

    openBoard(boardId);
}

function renderBoardMenu() {
    boardList.innerHTML = "";

    const boardEntries = Array.from(boardRegistry.entries());

    if (boardEntries.length === 0) {
        const emptyMessage = document.createElement("p");

        emptyMessage.classList.add("empty-message");
        emptyMessage.innerText = "You do not have any boards yet.";

        boardList.appendChild(emptyMessage);
        return;
    }

    boardEntries.forEach(([boardId, boardInfo]) => {
        const boardCard = document.createElement("div");
        boardCard.classList.add("board-card");

        const optionsButton = document.createElement("button");
        optionsButton.classList.add("board-options");
        optionsButton.innerText = "⋯";
        optionsButton.type = "button";

        const openButton = document.createElement("button");
        openButton.classList.add("open-board-button");
        openButton.innerText = boardInfo.name;
        openButton.type = "button";

        // labels 
        const role = boardRoles.get(boardId); 
        const ownerName = boardOwners.get(boardId);

        // Add your label once your role is known 
        if(role){
            const roleLabel = document.createElement("span");
            roleLabel.classList.add("board-role");

            if(role === "owner"){
                roleLabel.innerText = "Owner";
            }else{
                roleLabel.innerText = ownerName ? `${ownerName} shared with you`: "Shared with you" ;
                roleLabel.classList.add("shared");
            }

            openButton.appendChild(roleLabel);

        }



        optionsButton.addEventListener("click", (event) => {
            event.stopPropagation();
            showBoardMenu(boardId, boardInfo, optionsButton);
        });

        openButton.addEventListener("click", () => {
            openBoard(boardId);
        });

        boardCard.appendChild(optionsButton);
        boardCard.appendChild(openButton);

        boardList.appendChild(boardCard);
    });
}

function showBoardMenu(boardId, boardInfo, optionsButton) {
    closeActiveMenu();

    const menu = document.createElement("div");
    menu.classList.add("board-menu");

    const renameButton = document.createElement("button");
    renameButton.innerText = "Rename board";

    // checks if youre owner
    const isOwner = boardRoles.get(boardId) === "owner";


    const deleteButton = document.createElement("button");
    deleteButton.innerText = isOwner ? "Delete board" : "Remove from my Boards"; // if owner -> deletes ; if member -> removes from your boards  
    deleteButton.classList.add("delete-option");

    renameButton.addEventListener("click", () => {
        const newName = prompt(
            "Enter a new board name:",
            boardInfo.name
        );

        if (newName && newName.trim() !== "") {
            boardRegistry.set(boardId, {
                name: newName.trim()
            });
        }

        closeActiveMenu();
    });

    // lets server know so it doesnt come back when refreshed
    deleteButton.addEventListener("click", async () => {
        const confirmed = confirm(isOwner
            ? `Delete "${boardInfo.name}" for everyone its shared with?` : `Remove "${boardInfo.name}" from your boards?`
        );

        if (!confirmed) {
            return;
        }

        closeActiveMenu();

        // Asks the server to either delete (owner) or remove board (member)
        const response = await fetch(
            `${AUTH_URL}/boards/${encodeURIComponent(boardId)}`, {
                method: "DELETE", 
                headers:{
                    "Authorization": `Bearer ${authToken}`
                }
            }
        );

        boardRoles.delete(boardId);
        boardOwners.delete(boardId);
        boardRegistry.delete(boardId);

        
    });

    menu.appendChild(renameButton);
    menu.appendChild(deleteButton);

    document.body.appendChild(menu);

    const position = optionsButton.getBoundingClientRect();

    menu.style.top = `${position.bottom + 8 + window.scrollY}px`;
    menu.style.left = `${position.left + window.scrollX}px`;

    activeMenu = menu;
}

function openBoard(boardId) {
    closeBoardConnection();

    currentBoardId = boardId;

    boardDoc = new Y.Doc();

    boardProvider = new HocuspocusProvider({
        url: WEBSOCKET_URL,
        name: `kanban-board-${boardId}`,
        document: boardDoc,
        token: authToken
    });

    // follow this connection 
    trackConnection(boardProvider);
    updateConnectionStatus();

    offlineProvider = new IndexeddbPersistence(
        `kanban-board-${boardId}`,
        boardDoc
    );

    const boardInfo = boardRegistry.get(boardId);
    const metadata = boardDoc.getMap("metadata");
    const tasks = boardDoc.getMap("tasks");
    const lanesMap = boardDoc.getMap("lanes");
    


    if (!metadata.has("title")) {
        metadata.set("title", boardInfo?.name || "Kanban Board");
    }

    metadata.observe(() => {
        boardTitle.innerText = metadata.get("title");
    });

    tasks.observeDeep(() => {
        renderTasks(tasks);
    });

    lanesMap.observe(() => {
      renderLanes();
      renderTasks(tasks);
      getLanes().forEach((lane) => {
        lane.addEventListener("dragover", (event) => {
          event.preventDefault();
        });

        lane.addEventListener("drop", (event) => {
          event.preventDefault();

          if (!draggedTaskId) {
             return;
          }

          moveTask(draggedTaskId, lane.dataset.lane);
        });
      });
    });

    boardProvider.awareness.setLocalStateField("user", {
        name: currentUser.username,
        color: "#2563eb"
    });

    boardProvider.awareness.on("change", () => {
        renderOnlineUsers(boardProvider.awareness);
    });

    boardMenuView.classList.add("hidden");
    boardView.classList.remove("hidden");

    boardTitle.innerText = metadata.get("title");

    renderLanes();
    renderTasks(tasks);
}

async function shareCurrentBoard() {
    if (!currentBoardId) {
        return;
    }

    const username = prompt("Enter the username to share this board with:");

    if (!username || !username.trim()) {
        return;
    }

    const response = await fetch(
        `${AUTH_URL}/boards/${encodeURIComponent(currentBoardId)}/share`,
        {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${authToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ username: username.trim() })
        }
    );

    const data = await response.json();

    if (!response.ok) {
        alert(data.error || "The board could not be shared.");
        return;
    }

    alert(data.message);
}

function closeBoardConnection() {
    if (boardProvider) {
        // forget the boards connection info
        providerStatus.delete(boardProvider);
        providerWaiting.delete(boardProvider);
        
        
        boardProvider.destroy();
        boardProvider = null;

        updateConnectionStatus(); // status goes back 
    }

    if (offlineProvider) {
        offlineProvider.destroy();
        offlineProvider = null;
    }

    if (boardDoc) {
        boardDoc.destroy();
        boardDoc = null;
    }
}

function showBoardList() {
    closeBoardConnection();
    closeActiveMenu();

    boardView.classList.add("hidden");
    boardMenuView.classList.remove("hidden");

    renderBoardMenu();
}

function renderOnlineUsers(awareness) {
    const users = Array.from(
        awareness.getStates().values()
    )
    .map((state) => state.user?.name)
    .filter(Boolean);

    onlineUsers.innerText =
    users.length > 0
    ? `Online: ${users.join(", ")}`
    : "";
}

function getTasksMap() {
    return boardDoc.getMap("tasks");
}

function getLanesMap() {
    return boardDoc.getMap("lanes");
}

// Gets todays date 
function getTodayString(){
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0"); // add 1 cause it be starting at 0 
    const day = String(now.getDate()).padStart(2, "0");

    return `${now.getFullYear()}-${month}-${day}`;
}

// makes the date into short form eg. Dec 11  
function formatDueDate(due){
    const [year, month, day] = due.split("-").map(Number);
    // now we taking one away from the month cause starts at 0  
    return new Date(year, month - 1, day).toLocaleDateString(undefined, {month: "short", day:"numeric"}); 

}


function createTask(text, color, due) {
    const tasks = getTasksMap();
    const taskId = createId();
    const task = new Y.Map();

    task.set("text", text);
    task.set("color", color);
    const firstLaneId = getLanesMap().keys().next().value;
    task.set("lane", firstLaneId);
    task.set("position", Date.now());

    tasks.set(taskId, task);

    // put the due date only when date chosen
    if(due){
        task.set("due", due);
    }
}

function getTaskEntries(tasks) {
    return Array.from(tasks.entries()).sort(([, first], [, second]) => {
        return first.get("position") - second.get("position");
    });
}

function renderTasks(tasks) {
    getLanes().forEach((lane) => {
        const laneName = lane.dataset.lane;
        const taskList = lane.querySelector(".task-list");

        taskList.innerHTML = "";

        getTaskEntries(tasks).forEach(([taskId, task]) => {
            if (task.get("lane") !== laneName) {
                return;
            }

            taskList.appendChild(
                createTaskElement(taskId, task)
            );
        });
    });
}

function createTaskElement(taskId, task) {
    const element = document.createElement("div");

    element.classList.add("task");
    element.draggable = true;
    element.style.backgroundColor = task.get("color");

    const text = document.createElement("span");
    text.classList.add("task-text");
    text.innerText = task.get("text");

// due date shown on the box 
    const body = document.createElement("div");
    body.classList.add("task-body");
    body.appendChild(text);

    const due = task.get("due");
// show the label only if a date is picked 
    if(due){
        const dueLabel = document.createElement("span");
        dueLabel.classList.add("task-due");

        const overdue = due < getTodayString() && task.get("lane") !== "done";

        dueLabel.innerText = overdue
        ? `Overdue - ${formatDueDate(due)}` // overdue 
        : `Due ${formatDueDate(due)}`;  // regular due 

        // for adding red outline 
        if(overdue){
            element.classList.add("overdue"); 
        }
        body.appendChild(dueLabel);
    }

    // tasks descriptions 
    const description = task.get("description");


    // only add if the task had the description 
    if(description){
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.classList.add("description-toggle");


        const details = document.createElement("p");
        details.classList.add("task-description");
        details.innerText = description;

        // show or hide text 
        function updateToggle(){
            const isOpen = openDescriptions.has(taskId);

            details.classList.toggle("hidden", !isOpen);
            toggle.innerText = isOpen ? "▾ Hide Details" : "▸ Show Details ";
        }

        // click event 
        toggle.addEventListener("click", (event) => {
            event.stopPropagation();

            if(openDescriptions.has(taskId)){
                openDescriptions.delete(taskId);
            }else{
                openDescriptions.add(taskId);
            }

            updateToggle();
        });

        updateToggle();

        body.appendChild(toggle);
        body.appendChild(details);
    }






    const optionsButton = document.createElement("button");
    optionsButton.classList.add("task-options");
    optionsButton.innerText = "⋯";
    optionsButton.type = "button";

    optionsButton.addEventListener("click", (event) => {
        event.stopPropagation();
        showTaskMenu(taskId, task, optionsButton);
    });

    element.addEventListener("dragstart", () => {
        draggedTaskId = taskId;
        element.classList.add("dragging");
    });

    element.addEventListener("dragend", () => {
        draggedTaskId = null;
        element.classList.remove("dragging");
    });

    element.appendChild(body);
    element.appendChild(optionsButton);

    return element;
}

function showTaskMenu(taskId, task, optionsButton) {
    closeActiveMenu();

    const menu = document.createElement("div");
    menu.classList.add("task-menu");

    const editButton = document.createElement("button");
    editButton.innerText = "Edit task";


    // color option for the edit task 
    const colorOption = document.createElement("label");
    colorOption.classList.add("color-option");
    colorOption.innerText = "Color";

    // color picker 
    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.value = task.get("color");
    colorInput.setAttribute("list", "preset-color");
    colorOption.appendChild(colorInput);


    // 
    const dueOption = document.createElement("label");
    dueOption.classList.add("due-option");
    dueOption.innerText = "Due :";

    const dueInput = document.createElement("Input");
    dueInput.type = "date";
    dueInput.value = task.get("due") || "";

    dueOption.appendChild(dueInput);

    dueInput.addEventListener("change", () => {
        if(dueInput.value){
            task.set("due", dueInput.value);
        }else{
            task.delete("due");
        }
        closeActiveMenu();
    });

    // description label 
    const descriptionOption = document.createElement("label");
    descriptionOption.classList.add("description-option");
    descriptionOption.innerText = "Description:";

    // description text box 
    const descriptionInput = document.createElement("textarea");
    descriptionInput.rows = 3;
    descriptionInput.placeholder = "Add in details...";
    descriptionInput.value = task.get("description") || "";

    descriptionOption.appendChild(descriptionInput);

    descriptionInput.addEventListener("change", () => {
        const newDescription = descriptionInput.value.trim();

        // save new description 
        if(newDescription){
            openDescriptions.add(taskId);
            task.set("description", newDescription); 
        }else{
            task.delete("description"); // remove description if text box is empty 
        }
    });




    const deleteButton = document.createElement("button");
    deleteButton.innerText = "Delete task";
    deleteButton.classList.add("delete-option");

    editButton.addEventListener("click", () => {
        const newText = prompt(
            "Edit task:",
            task.get("text")
        );

        if (newText && newText.trim() !== "") {
            task.set("text", newText.trim());
        }

        closeActiveMenu();
    });

    
    colorInput.addEventListener("change", () => {
        task.set("color", colorInput.value);
        closeActiveMenu();
    });

    deleteButton.addEventListener("click", () => {
        const confirmed = confirm("Delete this task?");

        if (confirmed) {
            getTasksMap().delete(taskId);
            closeActiveMenu();
        }
    });

    menu.appendChild(editButton);
    menu.appendChild(colorOption);
    menu.appendChild(dueOption); // Added due date row 
    menu.appendChild(descriptionOption); // Added description option 
    menu.appendChild(deleteButton);

    document.body.appendChild(menu);

    const position = optionsButton.getBoundingClientRect();

    // added in so that edit task stays in place now 
    menu.style.top = `${position.bottom + 8 + window.scrollY}px`;
    menu.style.left = `${position.right - menu.offsetWidth + window.scrollX}px`;

    activeMenu = menu;
}

function moveTask(taskId, laneId) {
    const task = getTasksMap().get(taskId);

    if (!task) {
        return;
    }

    task.set("lane", laneId);
    task.set("position", Date.now());
}

function renderLanes() {
  lanesContainer.innerHTML ="";

  getLanesMap().forEach((lane, laneId) => {
    createLaneElement(laneId, lane.get("laneName"));
  });
}

function deleteLane(laneId) {
  const lanes = getLanesMap();
  lanes.delete(laneId);
}

function createLaneElement(laneId, name) {
  const lane = document.createElement("section");

  lane.className = "swim-lane";
  lane.dataset.lane = laneId;

  const deleteButton = document.createElement("button");
  deleteButton.className ="primary-button";
  deleteButton.innerText = "✕";

  deleteButton.addEventListener("click", () => {
    deleteLane(laneId);
  });

  lane.innerHTML = `
    <h2 class="heading">${name}</h2>
    <div class="task-list"></div>
    `;

  lane.appendChild(deleteButton);
  lanesContainer.appendChild(lane);
}

const sectionForm = document.getElementById("section-form");

function createLane(text) {
    const lanes = getLanesMap();
    const laneId = createId();
    const lane = new Y.Map();

    lane.set("laneName", text);
    lane.set("position", Date.now());

    lanes.set(laneId, lane);
}

sectionForm.addEventListener("submit", () => {
  event.preventDefault();
  const name = document.getElementById("section-name").value.trim(); 

  if (!name) {
    return;
  }

  createLane(name);
  document.getElementById("section-name").value = "";
});

createBoardButton.addEventListener("click", createNewBoard);

if (shareBoardButton) {
    shareBoardButton.addEventListener("click", shareCurrentBoard);
}

backToBoardsButton.addEventListener("click", showBoardList);

todoForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const text = todoInput.value.trim();

    if (!text) {
        return;
    }

    createTask(text, todoColor.value, todoDue.value); // added due date to pass to 

    todoInput.value = "";
    todoDue.value = ""; // clear date for next task
});

boardTitle.addEventListener("blur", () => {
    if (!boardDoc) {
        return;
    }

    const title = boardTitle.innerText.trim();

    if (!title) {
        return;
    }

    const metadata = boardDoc.getMap("metadata");
    metadata.set("title", title);

    const boardInfo = boardRegistry.get(currentBoardId);

    if (boardInfo) {
        boardRegistry.set(currentBoardId, {
            name: title
        });
    }
});

document.addEventListener("click", (event) => {
    if (
        activeMenu &&
        !activeMenu.contains(event.target) &&
        !event.target.classList.contains("board-options") &&
        !event.target.classList.contains("task-options")
    ) {
        closeActiveMenu();
    }
});

renderBoardMenu();

// Check your boards against the server 
let accessibleBoardsLoaded = false;

rootProvider.on("synced", ({state }) => {

    if(!state || accessibleBoardsLoaded){
        return;
    }

accessibleBoardsLoaded = true;

loadAccessibleBoards().catch((error) => {
    console.error("Could not load shared boards:", error);
});

});

