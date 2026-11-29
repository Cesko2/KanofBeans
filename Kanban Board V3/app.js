import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { IndexeddbPersistence } from "y-indexeddb";

const WEBSOCKET_URL =
window.location.hostname === "localhost"
? "ws://localhost:1234"
: `ws://${window.location.hostname}:1234`;

const ROOT_ROOM = "kanban-board-registry";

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
const connectionStatus = document.getElementById("connection-status");
const onlineUsers = document.getElementById("online-users");

const lanes = document.querySelectorAll(".swim-lane");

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

const rootDoc = new Y.Doc();

const rootProvider = new HocuspocusProvider({
  url: WEBSOCKET_URL,
  name: ROOT_ROOM,
  document: rootDoc,

  onConnect() {
    connectionStatus.innerText = "Connected";
  },

  onDisconnect() {
    connectionStatus.innerText = "Disconnected";
  },

  onAuthenticationFailed() {
    connectionStatus.innerText = "Authentication Failed";
  }
});

const boardRegistry = rootDoc.getMap("boards");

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

function createNewBoard() {
    const name = prompt("Enter a name for the new board:");

    if (!name || name.trim() === "") {
        return;
    }

    const boardId = createId();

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

    const deleteButton = document.createElement("button");
    deleteButton.innerText = "Delete board";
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

    deleteButton.addEventListener("click", () => {
        const confirmed = confirm(
            `Delete "${boardInfo.name}"?`
        );

        if (!confirmed) {
            return;
        }

        boardRegistry.delete(boardId);
        closeActiveMenu();
    });

    menu.appendChild(renameButton);
    menu.appendChild(deleteButton);

    document.body.appendChild(menu);

    const position = optionsButton.getBoundingClientRect();

    menu.style.top = `${position.bottom + 8}px`;
    menu.style.left = `${position.left}px`;

    activeMenu = menu;
}

function openBoard(boardId) {
    closeBoardConnection();

    currentBoardId = boardId;

    boardDoc = new Y.Doc();

    boardProvider = new HocuspocusProvider({
        url: WEBSOCKET_URL,
        name: `kanban-board-${boardId}`,
        document: boardDoc
    });

    offlineProvider = new IndexeddbPersistence(
        `kanban-board-${boardId}`,
        boardDoc
    );

    const boardInfo = boardRegistry.get(boardId);
    const metadata = boardDoc.getMap("metadata");
    const tasks = boardDoc.getMap("tasks");

    if (!metadata.has("title")) {
        metadata.set("title", boardInfo?.name || "Kanban Board");
    }

    metadata.observe(() => {
        boardTitle.innerText = metadata.get("title");
    });

    tasks.observeDeep(() => {
        renderTasks(tasks);
    });

    boardProvider.on("status", ({ status }) => {
        connectionStatus.innerText =
        status === "connected"
        ? "Connected"
        : "Disconnected";
    });

    boardProvider.awareness.setLocalStateField("user", {
        name: "User",
        color: "#2563eb"
    });

    boardProvider.awareness.on("change", () => {
        renderOnlineUsers(boardProvider.awareness);
    });

    boardMenuView.classList.add("hidden");
    boardView.classList.remove("hidden");

    boardTitle.innerText = metadata.get("title");

    renderTasks(tasks);
}

function closeBoardConnection() {
    if (boardProvider) {
        boardProvider.destroy();
        boardProvider = null;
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

function createTask(text, color) {
    const tasks = getTasksMap();
    const taskId = createId();
    const task = new Y.Map();

    task.set("text", text);
    task.set("color", color);
    task.set("lane", "todo");
    task.set("position", Date.now());

    tasks.set(taskId, task);
}

function getTaskEntries(tasks) {
    return Array.from(tasks.entries()).sort(([, first], [, second]) => {
        return first.get("position") - second.get("position");
    });
}

function renderTasks(tasks) {
    lanes.forEach((lane) => {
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

    element.appendChild(text);
    element.appendChild(optionsButton);

    return element;
}

function showTaskMenu(taskId, task, optionsButton) {
    closeActiveMenu();

    const menu = document.createElement("div");
    menu.classList.add("task-menu");

    const editButton = document.createElement("button");
    editButton.innerText = "Edit task";

    const colorSelect = document.createElement("select");

    colors.forEach((color) => {
        const option = document.createElement("option");

        option.value = color.value;
        option.innerText = color.name;
        option.selected = color.value === task.get("color");

        colorSelect.appendChild(option);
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

    colorSelect.addEventListener("change", () => {
        task.set("color", colorSelect.value);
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
    menu.appendChild(colorSelect);
    menu.appendChild(deleteButton);

    document.body.appendChild(menu);

    const position = optionsButton.getBoundingClientRect();

    menu.style.top = `${position.bottom + 8}px`;
    menu.style.left = `${position.right - menu.offsetWidth}px`;

    activeMenu = menu;
}

function moveTask(taskId, laneName) {
    const task = getTasksMap().get(taskId);

    if (!task) {
        return;
    }

    task.set("lane", laneName);
    task.set("position", Date.now());
}

createBoardButton.addEventListener("click", createNewBoard);

backToBoardsButton.addEventListener("click", showBoardList);

todoForm.addEventListener("submit", (event) => {
    event.preventDefault();

    const text = todoInput.value.trim();

    if (!text) {
        return;
    }

    createTask(text, todoColor.value);

    todoInput.value = "";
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

lanes.forEach((lane) => {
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
