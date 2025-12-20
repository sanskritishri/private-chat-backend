const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const jwt = require("jsonwebtoken");

const bcrypt = require("bcrypt");
const JWT_SECRET = "my_super_secret_key"; // abhi simple, baad me env me jayega

const app = express();
app.use(cors());
app.use(express.json());

// ----------------------
// In-memory user storage (NO DB)
// ----------------------
const users = []; // { email, password }

// ----------------------
// HTTP + SOCKET SERVER
// ----------------------
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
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
// USER SIGNUP API
// ----------------------
app.post("/signup", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password required" });
    }

    const userExists = users.find(u => u.email === email);
    if (userExists) {
      return res.status(400).json({ message: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    users.push({ email, password: hashedPassword });

    res.json({ message: "Signup successful ✅" });
  } catch (err) {
    res.status(500).json({ message: "Signup failed" });
  }
});

// ----------------------
// USER LOGIN API
// ----------------------
app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password required" });
    }

    const user = users.find(u => u.email === email);
    if (!user) {
      return res.status(400).json({ message: "User not found" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid password" });
    }

    const token = jwt.sign(
      { email: user.email },
      JWT_SECRET,
      { expiresIn: "1h" }
    );

    res.json({ message: "Login successful ✅", token });
  } catch (err) {
    res.status(500).json({ message: "Login failed" });
  }
});

// ----------------------
// JWT AUTH MIDDLEWARE
// ----------------------
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ message: "No token provided" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // { email }
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid token" });
  }
}

// ----------------------
// PROTECTED ROUTE (TEST)
// ----------------------
app.get("/profile", authMiddleware, (req, res) => {
  res.json({
    message: "Access granted ✅",
    user: req.user
  });
});

// ----------------------
// SOCKET JWT AUTH
// ----------------------
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;

  if (!token) {
    return next(new Error("Authentication error: No token"));
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    socket.user = decoded; // { email }
    next();
  } catch (err) {
    return next(new Error("Authentication error: Invalid token"));
  }
});



// ----------------------
// SOCKET CONNECTION (FINAL CLEAN)
// ----------------------
const onlineUsers = {}; // email -> socket.id
io.on("connection", (socket) => {
  const email = socket.user.email;

  // ✅ save online user
  onlineUsers[email] = socket.id;

  console.log(email, "is online");

  // 🔹 send online status to requester
  socket.on("check_status", (data) => {
    const isOnline = !!onlineUsers[data.email];
    socket.emit("status_result", {
      email: data.email,
      status: isOnline ? "online" : "offline"
    });
  });

  // 🔹 notify others (optional live update)
  socket.broadcast.emit("user_status", {
    email,
    status: "online"
  });

  socket.on("disconnect", () => {
    delete onlineUsers[email];

    socket.broadcast.emit("user_status", {
      email,
      status: "offline"
    });

    console.log(email, "is offline");
  });


socket.on("voice_message", data => {
  const target = onlineUsers[data.to];
  if (target) {
    io.to(target).emit("voice_message", {
      from: socket.user.email,
      audio: data.audio
    });
  }
});

  // TYPING START
socket.on("typing", (data) => {
  const target = onlineUsers[data.to];
  if (target) {
    io.to(target).emit("typing", {
      from: socket.user.email
    });
  }
});

// TYPING STOP
socket.on("stop_typing", (data) => {
  const target = onlineUsers[data.to];
  if (target) {
    io.to(target).emit("stop_typing");
  }
});


  // SEND MESSAGE (receiver only)
  socket.on("private_message", (msg) => {
    const target = onlineUsers[msg.to];
    if (target) {
      io.to(target).emit("private_message", {
        ...msg,
        from: email
      });
    }
  });

// CALL SIGNALING
socket.on("call_user", data => {
  const target = onlineUsers[data.to];
  if (target) {
    io.to(target).emit("incoming_call", {
      from: socket.user.email
    });
  }
});

socket.on("call_answer", data => {
  const target = onlineUsers[data.to];
  if (target) {
    io.to(target).emit("call_accepted");
  }
});

socket.on("call_end", data => {
  const target = onlineUsers[data.to];
  if (target) {
    io.to(target).emit("call_ended");
  }
});


  // WebRTC signaling
socket.on("webrtc_offer", data => {
  const target = onlineUsers[data.to];
  if (target) {
    io.to(target).emit("webrtc_offer", {
      from: socket.user.email,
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

  
  socket.on("seen", data => {
  const target = onlineUsers[data.to];
  if (target) io.to(target).emit("seen", data);
});
 // EDIT
  socket.on("edit_message", (data) => {
    const target = onlineUsers[data.to];
    if (target) io.to(target).emit("edit_message", data);
  });

  // DELETE
  socket.on("delete_message", (data) => {
    const target = onlineUsers[data.to];
    if (target) io.to(target).emit("delete_message", data);
  });

  // REACTION
  socket.on("reaction", (data) => {
    const target = onlineUsers[data.to];
    if (target) io.to(target).emit("reaction", data);
  });

  socket.on("disconnect", () => {
    delete onlineUsers[email];
  });
});


// ----------------------
// SERVER START
// ----------------------
const PORT = process.env.PORT || 5001;
 
server.listen(PORT, () => {
  console.log("Server running on port", PORT);
});




