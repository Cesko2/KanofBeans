This README file exists for grading purposes and lists instructions about spinning up the project.

This project has only ever been run (to my knowledge) on a Linux command line, and requires the following commands in order to spin up:

1. Extract the file and then traverse to KanBan Board V3
2. Once in KanBan Board V3, run "npm install", this command installs all necessary dependencies to run our server, and the system cannot work without it.
3. After installing dependencies, run the next 3 commands in any order, in different terminals (or macroed to run concurrently in one terminal, I did not include the macro I did that with here):
  - "npm run server" - spins up websocket
  - "npm run dev" - creates a host address to place in a web browser to reach our file
  - "npm run auth" - spins up authentication server, user sign in does not function without it.
