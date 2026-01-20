const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");

const JWT_SECRET = "my_super_secret_key";

const app = express();
app.use(cors());
app.use(express.json());

// ----------------------
// In-memory storage
// ----------------------
const users = [];               // { email, password }
const onlineUsers = {};         // email -> socket.id

// ----------------------
// HTTP + SOCKET SERVER
// ----------------------
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "https://github.com/sanskritishri", // 🔥 IMPORTANT
    methods: ["GET", "POST"]
  }
});

// ----------------------
// TEST ROUTE
// ----------------------
app.get("/", (req, res) => {
  res.send("Server is running ✅");
});

// ----------------------
// SIGNUP
// ----------------------
app.post("/signup", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password required" });
  }

  if (users.find(u => u.email === email)) {
    return res.status(400).json({ message: "User already exists" });
  }

  const hash = await bcrypt.hash(password, 10);
  users.push({ email, password: hash });

  res.json({ message: "Signup successful" });
});

// ----------------------
// LOGIN
// ----------------------
app.post("/login", async (req, res) => {
  const { email, password } = req.body;

  const user = users.find(u => u.email === email);
  if (!user) {
    return res.status(400).json({ message: "User not found" });
  }

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) {
    return res.status(400).json({ message: "Invalid password" });
  }

  const token = jwt.sign({ email }, JWT_SECRET, { expiresIn: "1h" });
  res.json({ token });
});

// ----------------------
// SOCKET JWT AUTH
// ----------------------
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error("No token"));

  try {
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error("Invalid token"));
  }
});

// ----------------------
// SOCKET CONNECTION
// ----------------------
io.on("connection", socket => {
  const email = socket.user.email;
  onlineUsers[email] = socket.id;

  console.log(email, "connected");

  // -------- STATUS CHECK --------
  socket.on("check_status", data => {
    socket.emit("status_result", {
      email: data.email,
      status: onlineUsers[data.email] ? "online" : "offline"
    });
  });

  socket.broadcast.emit("user_status", {
    email,
    status: "online"
  });

  // -------- TEXT MESSAGE (MAIN) --------
  socket.on("private_message", msg => {
    const target = onlineUsers[msg.to];
    if (target) {
      io.to(target).emit("private_message", {
        ...msg,
        from: email
      });
    }
  });

  // -------- TYPING --------
  socket.on("typing", data => {
    const target = onlineUsers[data.to];
    if (target) {
      io.to(target).emit("typing", { from: email });
    }
  });

  socket.on("stop_typing", data => {
    const target = onlineUsers[data.to];
    if (target) {
      io.to(target).emit("stop_typing");
    }
  });

  // -------- CALL SIGNALING (UNCHANGED) --------
  socket.on("call_user", data => {
    const target = onlineUsers[data.to];
    if (target) {
      io.to(target).emit("incoming_call", { from: email });
    }
  });

  socket.on("webrtc_offer", data => {
    const target = onlineUsers[data.to];
    if (target) {
      io.to(target).emit("webrtc_offer", {
        from: email,
        offer: data.offer
      });
    }
  });

  socket.on("webrtc_answer", data => {
    const target = onlineUsers[data.to];
    if (target) {
      io.to(target).emit("webrtc_answer", data.answer);
    }
  });

  socket.on("webrtc_ice", data => {
    const target = onlineUsers[data.to];
    if (target) {
      io.to(target).emit("webrtc_ice", data.candidate);
    }
  });

  // -------- DISCONNECT (ONLY ONCE) --------
  socket.on("disconnect", () => {
    delete onlineUsers[email];

    socket.broadcast.emit("user_status", {
      email,
      status: "offline"
    });

    console.log(email, "disconnected");
  });
});

// ----------------------
// START SERVER
// ----------------------
const PORT = process.env.PORT || 5001;
server.listen(PORT, () => {
  console.log("Server running on port", PORT);
});
