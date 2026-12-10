import dotenv from 'dotenv';
import dns from 'dns';
dns.setServers(['8.8.8.8', '1.1.1.1']);
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import path from 'path';
import multer from 'multer';
import { fileURLToPath } from 'url';   
import session from 'express-session';
import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import fs from 'fs';
import { Readable } from 'stream';
import cron from 'node-cron';
<<<<<<< HEAD
=======
import bracketRoutes from './routes/bracket.js';
import calendarRoutes from './routes/calendar.js';
import { sendEmail } from './routes/email.js';
>>>>>>> 608249058adefda3da192470b2224e103188d72e

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STALE_THRESHOLD_DAYS = process.env.STALE_THRESHOLD_DAYS || 30;

// Load environment variables from .env file (if it exists), otherwise rely on environment variables (e.g. in Azure)
const envPath = path.join(__dirname, '.env'); 
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config(); // Azure will use environment variables
}

// Create Express application
const app = express();
const port = process.env.PORT || 3000;
app.use(cors()); // Allow CORS 

// Use files from the static folder
app.use(express.static(path.join(__dirname, 'static')));

// Include JSON middleware (for /login)
app.use(express.json());
<<<<<<< HEAD
=======
app.use('/api/bracket', bracketRoutes);
app.use('/api/calendar', calendarRoutes);
>>>>>>> 608249058adefda3da192470b2224e103188d72e

// Session setup for authentication
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: true,
}));
app.use(passport.initialize());
app.use(passport.session());

// Flyer submissions feature flag (file-backed)
const FLAG_FILE = path.join(__dirname, 'feature-flags.json');

function ensureFlagFile() {
    if (!fs.existsSync(FLAG_FILE)) {
        fs.writeFileSync(
            FLAG_FILE,
            JSON.stringify({ submissionsEnabled: true }, null, 2)
        );
    }
}

function getSubmissionsEnabled() {
    try {
        ensureFlagFile();
        const data = JSON.parse(fs.readFileSync(FLAG_FILE, 'utf-8'));
        return !!data.submissionsEnabled;
    } catch {
        return true; // fail-open if unreadable
    }
}

function setSubmissionsEnabled(enabled) {
    ensureFlagFile();
    fs.writeFileSync(
        FLAG_FILE,
        JSON.stringify({ submissionsEnabled: !!enabled }, null, 2)
    );
    return !!enabled;
}

// Expose for routers (EX: routes/upload.js)
app.locals.getSubmissionsEnabled = getSubmissionsEnabled;
app.locals.setSubmissionsEnabled = setSubmissionsEnabled;


// redirected to routes/upload.js
import uploadRoutes from './routes/upload.js';
app.use('/upload', uploadRoutes);

// redirects to routes/auth.js
import authRoutes from './routes/auth.js';
app.use('/', authRoutes);


// Middleware to protect routes
function isAuthenticated(req, res, next) {
    if (req.isAuthenticated && req.isAuthenticated()) {
        return next();
    }
    return res.redirect('/auth/google');
}

// === Admin API to read/update the flag ===
app.get('/api/admin/submissions/enabled', isAuthenticated, (req, res) => {
    try {
        res.json({ submissionsEnabled: getSubmissionsEnabled() });
    } catch (e) {
        console.error('Read flag failed:', e);
        res.status(500).json({ error: 'Unable to read feature flag' });
    }
});

app.put('/api/admin/submissions/enabled', isAuthenticated, (req, res) => {
    try {
        const { enabled } = req.body;
        if (typeof enabled !== 'boolean') {
            return res.status(400).json({ error: '`enabled` must be boolean' });
        }
        const updated = setSubmissionsEnabled(enabled);
        res.json({ submissionsEnabled: updated });
    } catch (e) {
        console.error('Write flag failed:', e);
        res.status(500).json({ error: 'Unable to update feature flag' });
    }
});

// MongoURI - Ensure to use an environment variable for better security in production
const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI) {
    console.error("MONGO_URI is missing");
    process.exit(1);
}

// Connect to MongoDB
mongoose.connect(MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
});

const db = mongoose.connection.useDb('EcamsBB');

// MongoDB model for the professor data
const User = db.model(
    'User',
    new mongoose.Schema({
        fname: String,
        lname: String,
        email: String,
        dept: String,
        office: String,
        num_ratings: { type: Number, default: 0 },
        overall_rating: { type: String, default: '0' },
        image: String, // New field for image
    }),
    'Professors'
);

// This allows users to be added for mongo
const AllowedEmail = db.model(
    'AllowedEmail',
    new mongoose.Schema({
        email: { type: String, required: true, unique: true }
    }),
    'AllowedEmails'
);

<<<<<<< HEAD




/* =========================
   SONG OF THE MONTH BRACKET
   (replaces the old flower bracket; see routes/songBracket.js)
========================= */

import { createSongBracketRouter } from './routes/songBracket.js';
app.use('/api/bracket', createSongBracketRouter());
=======
app.get("/api/node-version", (req, res) => {
    res.json({
        version: process.version,
        platform: process.platform
    });
});
>>>>>>> 608249058adefda3da192470b2224e103188d72e

/* =========================
   SERVER
========================= */

// Authentication code
// Passport configuration
passport.use(new GoogleStrategy({
    clientID: process.env.CLIENT_ID,
    clientSecret: process.env.CLIENT_SECRET,
    callbackURL: "/auth/google/callback"
},
    async (accessToken, refreshToken, profile, done) => {
        const userEmail = profile.emails[0].value; // Get the user's email

        // Check if the user is allowed
        const allowedUser = await AllowedEmail.findOne({ email: userEmail });
        if (allowedUser) {
            return done(null, profile); // User is allowed
        } else {
            return done(null, false, { message: 'Unauthorized user' }); // User is not allowed
        }
    }));

passport.serializeUser((user, done) => {
    done(null, user);
});

passport.deserializeUser((user, done) => {
    done(null, user);
});

/* Authentication routes THIS STUFF HAS BEEN MOVED TO /routes/auth.js
app.get('/auth/google', passport.authenticate('google', {
    scope: ['profile', 'email']
}));

app.get('/auth/google/callback',
    passport.authenticate('google', { failureRedirect: '/' }),
    (req, res) => {
        if (req.user) {
            res.redirect('/'); // Redirect to a protected route
        } else {
            res.status(403).send('Access denied: You are not authorized to access this site.');
        }
    }
);

app.get('/logout', (req, res) => {
    req.logout((err) => {
        if (err) {
            console.error('Logout error:', err); // Log the error for debugging
            return res.status(500).send('Logout failed'); // Send a response indicating failure
        }
        console.log('User logged out:', req.user); // Should be undefined after logout
        res.redirect('/'); // Redirect to home after logout
    });
});

// Check authentication status
app.get('/api/check-auth', (req, res) => {
    if (req.isAuthenticated()) {
        return res.status(200).json({ authenticated: true });
    }
    res.status(401).json({ authenticated: false });
});*/

// Home page route
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'static', 'index.html'));
});

// Professors page route
app.get('/professors', isAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, 'static', 'professors.html'));
});

// Slides page route
app.get('/slides', isAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, 'static', 'slides.html'));
});

app.get('/users', isAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, 'static', 'users.html'));
});

// Admin dashboard route (for layout.html)
app.get('/admin', isAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, 'static', 'layout.html'));
});

app.get('/bracket', isAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, 'static', 'bracket.html'));
});

app.get('/calendar', isAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname,'static', 'calendar.html'));
});




// Configuration for file uploads
const storage = multer.memoryStorage();
const upload = multer({ storage });

// Route to add an allowed email
app.post('/add-allowed-email', isAuthenticated, async (req, res) => {
    const { email } = req.body;
    try {
        const newEmail = new AllowedEmail({ email });
        await newEmail.save();
        res.status(201).json({ message: 'Email added successfully' });
    } catch (err) {
        console.error('Failed to add email:', err);
        res.status(500).json({ error: 'Failed to add email' });
    }
});

// Route to delete an allowed email
app.delete('/delete-allowed-email/:id', isAuthenticated, async (req, res) => {
    try {
        const email = await AllowedEmail.findByIdAndDelete(req.params.id);
        if (!email) {
            return res.status(404).json({ error: 'Email not found' });
        }
        res.json({ message: 'Email deleted successfully' });
    } catch (err) {
        console.error('Failed to delete email:', err);
        res.status(500).json({ error: 'Failed to delete email' });
    }
});

// Route to list all allowed emails
app.get('/allowed-emails', isAuthenticated, async (req, res) => {
    try {
        const emails = await AllowedEmail.find();
        res.json(emails);
    } catch (err) {
        console.error('Failed to fetch allowed emails:', err);
        res.status(500).json({ error: 'Failed to fetch allowed emails' });
    }
});
//Limit to proffessor images-> not more than 2 MB
const uploadProfessorImage = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024 } // 2 MB
});
function handleUploadError(err, _req, res, next) {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Image cannot be larger than 2 MB' });
    }
    next(err);
}

// Route to upload a professor with an image
app.post('/add-professor', isAuthenticated, uploadProfessorImage.single('image'), handleUploadError, async (req, res) => {  //before upload.single('image'), now using limit 
    try {
        const { fname, lname, email, dept, office } = req.body;

        // Create a readable stream from the uploaded file
        const readableStream = new Readable();
        readableStream.push(req.file.buffer);
        readableStream.push(null);

        // Upload the image to GridFS
        if (!gfsBucket) {
            return res.status(500).json({ error: "Storage not initialized yet" });
        }

        const uploadStream = gfsBucket.openUploadStream(req.file.originalname, {
            contentType: req.file.mimetype,
        });

        readableStream.pipe(uploadStream);

        uploadStream.on('finish', async () => {
            const file = await db.collection('slides.files').findOne({ filename: req.file.originalname });

            if (!file) {
                return res.status(500).json({ error: 'Image upload failed' });
            }

            // Create a new professor with the image fileId
            const newProfessor = new User({
                fname,
                lname,
                email,
                dept,
                office,
                image: file._id, // Save the image fileId
            });
            await newProfessor.save();
            res.status(201).json({ message: 'Professor added successfully' });
        });

        uploadStream.on('error', (err) => {
            console.error('Upload failed:', err);
            res.status(500).json({ error: 'Failed to upload image', details: err });
        });
    } catch (err) {
        console.error('Failed to add professor:', err);
        res.status(500).json({ error: 'Failed to add professor' });
    }
});

// Route to edit the professor info
app.put('/edit-professor/:id', isAuthenticated, uploadProfessorImage.single('image'), handleUploadError, async (req, res) => {  //change in uploading from upload.single('image') to limit
    try {
        const { fname, lname, email, dept, office } = req.body;
        const updateData = { fname, lname, email, dept, office };

        if (req.file) {
            // Create a readable stream from the uploaded file
            const readableStream = new Readable();
            readableStream.push(req.file.buffer);
            readableStream.push(null);

            // Upload the new image to GridFS
            if (!gfsBucket) {
                return res.status(500).json({ error: "Storage not initialized yet" });
            }

            const uploadStream = gfsBucket.openUploadStream(req.file.originalname, {
                contentType: req.file.mimetype,
            });

            readableStream.pipe(uploadStream);

            uploadStream.on('finish', async () => {
                const file = await db.collection('slides.files').findOne({ filename: req.file.originalname });

                if (!file) {
                    return res.status(500).json({ error: 'Image upload failed' });
                }

                updateData.image = file._id; // Update image fileId

                // Update the professor's data with the new image ID
                const professor = await User.findByIdAndUpdate(req.params.id, updateData, { new: true });
                if (!professor) {
                    return res.status(404).json({ error: 'Professor not found' });
                }
                res.json({ message: 'Professor updated successfully' });
            });

            uploadStream.on('error', (err) => {
                console.error('Upload failed:', err);
                return res.status(500).json({ error: 'Failed to upload image', details: err });
            });
        } else {
            // If no new image is uploaded, just update the other fields
            const professor = await User.findByIdAndUpdate(req.params.id, updateData, { new: true });
            if (!professor) {
                return res.status(404).json({ error: 'Professor not found' });
            }
            res.json({ message: 'Professor updated successfully' });
        }
    } catch (err) {
        console.error('Failed to edit professor:', err);
        res.status(500).json({ error: 'Failed to edit professor' });
    }
});

// Route to delete professor info
app.delete('/delete-professor/:id', isAuthenticated, async (req, res) => {
    try {
        const professor = await User.findByIdAndDelete(req.params.id);
        if (!professor) {
            return res.status(404).json({ error: 'Professor not found' });
        }
        res.json({ message: 'Professor deleted successfully' });
    } catch (err) {
        console.error('Failed to delete professor:', err);
        res.status(500).json({ error: 'Failed to delete professor' });
    }
});
//format for azure blob pictures name convention
function formatImageName(fname, lname) {
    return `${fname}_${lname}`
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

export default formatImageName;

// Route to return the list of all professors with images
app.get('/prof-list', async (req, res) => {
    try {
        const users = await User.find({}, '-image'); //Prof images temporarily disabled | Originally: "const users = await User.find();"
        console.log('Professors:', users);
        if (users.length === 0) {
            return res.status(200).json({ message: 'No professors found.', users: [] });
        }
        const usersWithBlobImages = users.map(u => {
            const imgName = formatImageName(u.fname, u.lname);
            return {
                ...u.toObject(),
                imageUrl: `https://ecamsblobstorageaccount.blob.core.windows.net/prof-images/${imgName}.png`
            };
        });

        res.json(usersWithBlobImages);
        //res.json(users);
    } catch (err) {
        console.error('Failed to fetch professors:', err);
        res.status(500).json({ error: 'Failed to fetch professors' });
    }
});

// Route to get data about a specific professor
app.get('/prof-info/:id', async (req, res) => {
    try {
        const professor = await User.findById(req.params.id, '-image'); // Prof images temporarily disabled | Ofiginally: "const professor = await User.findById(req.params.id);"
        if (!professor) {
            return res.status(404).json({ error: 'Professor not found' });
        }
        const imgName = formatImageName(professor.fname, professor.lname);

        res.json({
            ...professor.toObject(),
            imageUrl: `https://ecamsblobstorageaccount.blob.core.windows.net/prof-images/${imgName}.png`
        });
        //res.json(professor);
    } catch (error) {
        console.error('Error fetching professor:', error.message);
        res.status(500).json({ error: 'An error occurred while fetching the data' });
    }
});

// Initialize GridFS
let gfsBucket;
db.once('open', () => {
    gfsBucket = new mongoose.mongo.GridFSBucket(db.db, {
        bucketName: 'slides',
    });
    app.locals.gfsBucket = gfsBucket;
    app.locals.db = db;
    console.log('GridFSBucket for "slides" initialized.');
});


// Route to upload an image to MongoDB using GridFS

/*
app.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
  }

  try {
      const { description = '', notes = '' } = req.body;
      const readableStream = new Readable();
      readableStream.push(req.file.buffer);
      readableStream.push(null);

      const uploadStream = gfsBucket.openUploadStream(req.file.originalname, {
          contentType: req.file.mimetype,
      });

      readableStream.pipe(uploadStream);

      uploadStream.on('finish', async () => {
          const file = await db.collection('slides.files').findOne({ filename: req.file.originalname });

          if (!file) {
              return res.status(500).json({ error: 'File upload failed' });
          }

          await db.collection('Slides').insertOne({
              filename: file.filename,
              contentType: file.contentType,
              length: file.length,
              uploadDate: file.uploadDate,
              fileId: file._id,
              description: description,
              department: 'N/A',
              notes: notes,
              approved: false, // All slides are NOT approved by default
          });

          res.status(201).json({
              file,
              message: 'Image uploaded successfully',
              metadata: { description, approved: false }
          });
      });

      uploadStream.on('error', (err) => {
          console.error('Upload failed:', err);
          res.status(500).json({ error: 'Failed to upload image', details: err });
      });
  } catch (err) {
      console.error('Unexpected error during upload:', err);
      res.status(500).json({ error: 'Unexpected error occurred', details: err });
  }
});
*/

// Route to archive (not permanently delete) a slide
app.delete('/delete-slide/:id', isAuthenticated, async (req, res) => {
    try {
        const { id } = req.params;

        const fileId = new mongoose.Types.ObjectId(id);

        // Find slide metadata
        const slide = await db.collection('Slides').findOne({ fileId });

        if (!slide) {
            return res.status(404).json({ error: 'Slide not found' });
        }

        // Clone slide
        const archivedSlide = { ...slide };

        // Remove original _id so Mongo generates a new one
        delete archivedSlide._id;

        archivedSlide.archivedAt = new Date();
        archivedSlide.archivedBy = req.user?.email || 'system';

        await db.collection('ArchivedSlides').insertOne(archivedSlide);

        // Remove from active Slides
        await db.collection('Slides').deleteOne({ fileId });

        res.json({ message: 'Slide archived successfully' });

    } catch (err) {
        console.error('Failed to archive slide:', err);
        res.status(500).json({ error: 'Failed to archive slide', details: err });
    }
});

/* TODO: both this and AdminPanel.js on the main repo are both to be considered
   just proof of concept. This (kind of, barely) works as an authentication
   system but it is very very bad, and needs to be reworked ASAP */
const ACP_PASSWORD = process.env.ACP_PASSWORD;

app.post('/login', (req, res) => {
    const { password } = req.body;

    if (!password) {
        return res.status(400).json({
            success: false,
            message: "Password is required"
        });
    }

    if (password !== ACP_PASSWORD) {
        return res.status(401).json({
            success: false,
            message: "Invalid password"
        });
    }

    return res.status(200).json({
        success: true,
        message: "Login successful"
    });
});


// Route to fetch an image by fileId
app.get('/image/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const file = await db.collection('slides.files').findOne({ _id: new mongoose.Types.ObjectId(id) });

        if (!file) {
            console.log(`File not found: ${id}`);
            return res.status(404).json({ error: `File not found: ${id}` });
        }

        if (!gfsBucket) {
            return res.status(500).json({ error: "Storage not initialized yet" });
        }
        
        const readStream = gfsBucket.openDownloadStream(file._id);
        res.set('Content-Type', file.contentType);
        readStream.pipe(res);
    } catch (err) {
        console.error('Error fetching image:', err);
        res.status(500).json({ error: 'Failed to fetch image', details: err });
    }
});


app.get('/list-images', async (req, res) => {
    try {

        const allSlides = await db.collection('Slides').find().toArray();
        const now1 = new Date();


        for (const slide of allSlides) {
            // if statement to grab slides that are expired
            if (slide.expiresAt && new Date(slide.expiresAt) < now1 && !slide.archivedAt) {
                
                console.log(`Auto-archiving expired slide: ${slide.filename}`);

                // duplicates it and archives it if its expired 
                const archivedSlide = { ...slide };
                delete archivedSlide._id; // Let Mongo generate a new _id
                
                archivedSlide.archivedAt = now1;
                archivedSlide.archiveReason = 'expired';

                await db.collection('ArchivedSlides').insertOne(archivedSlide);

                // removes slide
                await db.collection('Slides').deleteOne({ fileId: slide.fileId });
            }
}

        const slides = await db.collection('Slides')
            .find({ archivedAt: null })
            .sort({ displayOrder: 1, submittedAt: -1 })
            .toArray();

        if (!slides || slides.length === 0) {
            return res.status(404).json({ message: 'No images found.' });
        }

        const now = new Date();

        slides.forEach(slide => {
            if (!slide.uploadDate) return;

            const uploadDate = new Date(slide.uploadDate);
            const ageMs = now - uploadDate;
            const ageDays = Math.floor(ageMs / (1000 * 60 * 60 * 24));

            if (ageDays >= STALE_THRESHOLD_DAYS) {
                console.warn(
                    `Slide "${slide.filename}" (${slide.fileId}) is ${ageDays} days old and may be obsolete.`
                );
            }
        });

        res.json(slides);

    } catch (err) {
        console.error('Failed to list images:', err);
        res.status(500).json({ error: 'Failed to list images', details: err });
    }
});
       cron.schedule('0 0 * * 0', async () => {
    console.log('Running weekly stale slide check...');

    try {
        const slides = await db.collection('Slides').find().toArray();
        const now = new Date();

        slides.forEach(slide => {
            if (!slide.uploadDate) return;

            const uploadDate = new Date(slide.uploadDate);
            const ageMs = now - uploadDate;
            const ageDays = Math.floor(ageMs / (1000 * 60 * 60 * 24));

            if (ageDays >= STALE_THRESHOLD_DAYS) {
                console.warn(
                    `Slide "${slide.filename}" (${slide.fileId}) is ${ageDays} days old and may be obsolete.`
                );
            }
        });

        console.log('Weekly stale slide check complete.');
    } catch (err) {
        console.error('Error during weekly stale slide check:', err);
    }

}, {
    timezone: "America/New_York"
});

// Route to list archived slides
app.get('/list-archived', isAuthenticated, async (req, res) => {
    try {
        const archivedSlides = await db.collection('ArchivedSlides')
            .find()
            .sort({ archivedAt: -1 })
            .toArray();

        res.json(archivedSlides);
    } catch (err) {
        console.error('Failed to list archived slides:', err);
        res.status(500).json({ error: 'Failed to list archived slides' });
    }
});

app.get('/list-approved-images', async (req, res) => {
    try {
        
        const allSlides = await db.collection('Slides').find().toArray();
        const now1 = new Date();
        for (const slide of allSlides) {
                // if statement to grab slides that are expired
                if (slide.expiresAt && new Date(slide.expiresAt) < now1 && !slide.archivedAt) {
                    
                    console.log(`Auto-archiving expired slide: ${slide.filename}`);

                    // duplicates it and archives it if its expired 
                    const archivedSlide = { ...slide };
                    delete archivedSlide._id; // Let Mongo generate a new _id
                    
                    archivedSlide.archivedAt = now1;
                    archivedSlide.archiveReason = 'expired';

                    await db.collection('ArchivedSlides').insertOne(archivedSlide);

                    // removes slide
                    await db.collection('Slides').deleteOne({ fileId: slide.fileId });
                }
            }
                

        const slides = await db.collection('Slides')
            .find({
                approved: true,
                archived: { $ne: true }
            })
            .sort({ displayOrder: 1, submittedAt: -1 }).toArray();

        res.json(slides);

    } catch (err) {
        console.error('Failed to list approved images:', err);
        res.status(500).json({ error: 'Failed to fetch approved images' });
    }
});

// Restore archived slide
app.post('/restore-slide/:id', isAuthenticated, async (req, res) => {
    try {
        const { id } = req.params;
        const fileId = new mongoose.Types.ObjectId(id);

        const archivedSlide = await db.collection('ArchivedSlides')
            .findOne({ fileId });

        if (!archivedSlide) {
            return res.status(404).json({ error: 'Archived slide not found' });
        }

        // 🔥 Prevent duplicates
        const existingSlide = await db.collection('Slides')
            .findOne({ fileId });

        if (existingSlide) {
            return res.status(400).json({ error: 'Slide already restored' });
        }

        // Remove archive metadata
        delete archivedSlide._id;
        delete archivedSlide.archivedAt;
        delete archivedSlide.archivedBy;
        delete archivedSlide.archiveReason;
        delete archivedSlide.declineReason;

        archivedSlide.expiresAt = null;

        await db.collection('Slides').insertOne(archivedSlide);

        await db.collection('ArchivedSlides')
            .deleteOne({ fileId });

        res.json({ message: 'Slide restored successfully' });

    } catch (err) {
        console.error('Failed to restore slide:', err);
        res.status(500).json({ error: 'Failed to restore slide' });
    }
});

//cannot be undone, use with caution 
app.delete('/delete-slide-permanent/:id', isAuthenticated, async (req, res) => {
    try {
        const { id } = req.params;
        const fileId = new mongoose.Types.ObjectId(id);

        const archivedSlide = await db.collection('ArchivedSlides').findOne({ fileId });

        if (!archivedSlide) {
            return res.status(404).json({ error: 'Archived slide not found' });
        }

    
        if (gfsBucket) {
            try {
                await gfsBucket.delete(fileId);
            } catch (gridfsErr) {
                console.error('GridFS deletion failed (file may already be gone):', gridfsErr);
            }
        }

        // Remove from DB
        await db.collection('ArchivedSlides').deleteOne({ fileId });

        res.json({ message: 'Slide permanently deleted' });
    } catch (err) {
        console.error('Failed to permanently delete slide:', err);
        res.status(500).json({ error: 'Failed to permanently delete slide', details: err.message });
    }
});

<<<<<<< HEAD
=======


>>>>>>> 608249058adefda3da192470b2224e103188d72e
// This is for approving slides
app.put('/approve-slide/:id', isAuthenticated, async (req, res) => {
    try {
        const { id } = req.params;
        const { approvedBy = '' } = req.body;

        const fileId = new mongoose.Types.ObjectId(id);

        // Find the slide before updating it
        const slide = await db.collection('Slides').findOne({ fileId });

        if (!slide) {
            return res.status(404).json({ error: 'Slide not found' });
        }

        const result = await db.collection('Slides').updateOne(
            { fileId },
            {
                $set: {
                    approved: true,
                    approvedBy: approvedBy,
                    approvedAt: new Date()
                }
            }
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({ error: 'Slide not found' });
        }

        // Send approval email to uploader
        if (slide.email) {
            try {
                await sendEmail(
                    slide.email,
                    'Your ECaMS Flyer Has Been Approved!',
                    `Hello,

Your flyer "${slide.filename}" has been approved and is now eligible to appear on the ECaMS Billboard.

Thank you for submitting to ECaMS!`
                );
            } catch (emailError) {
                console.error('Approval email failed:', emailError);
            }
        }

        res.json({ message: 'Slide approved successfully' });
    } catch (err) {
        console.error('Failed to approve slide:', err);
        res.status(500).json({ error: 'Failed to approve slide' });
    }
});



// This is for declining slides
app.put('/decline-slide/:id', isAuthenticated, async (req, res) => {
    try {
        const { id } = req.params;
        const fileId = new mongoose.Types.ObjectId(id);

        const slide = await db.collection('Slides').findOne({ fileId });

        if (!slide) {
            return res.status(404).json({ error: 'Slide not found' });
        }

        // Clone slide
        const archivedSlide = { ...slide };
        delete archivedSlide._id;

        archivedSlide.archivedAt = new Date();
        archivedSlide.archivedBy = req.user?.email || 'system';
        archivedSlide.declineReason = 'Admin declined submission';

        // Move to archive
        await db.collection('ArchivedSlides').insertOne(archivedSlide);

        // Remove from active Slides
        await db.collection('Slides').deleteOne({ fileId });

        // Send denial email to uploader
        if (slide.email) {
            try {
                await sendEmail(
                    slide.email,
                    'Update on Your ECaMS Flyer Submission',
                    `Hello,

Unfortunately, your flyer "${slide.filename}" was not approved for the ECaMS Billboard.

Reason: Admin declined submission.

If you have questions, please contact the ECaMS team.

Thank you for your submission.`
                );
            } catch (emailError) {
                console.error('Denial email failed:', emailError);
            }
        }

        res.json({ message: 'Slide declined and archived successfully' });

    } catch (err) {
        console.error('Failed to decline slide:', err);
        res.status(500).json({ error: 'Failed to decline slide' });
    }
});



app.put('/edit-expiry/:id', isAuthenticated, async (req, res) => {
    const { id } = req.params;
    let { expiresAt } = req.body;

    try {
        let parsedExpiry = null;

        if (expiresAt) {
            if (typeof expiresAt === 'number') {
                parsedExpiry = new Date(expiresAt);
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) {
                parsedExpiry = new Date(expiresAt + 'T23:59:59-08:00'); 
            } else {
                return res.status(400).json({ error: 'Invalid date format' });
            }
        }

        if (parsedExpiry && isNaN(parsedExpiry.getTime())) {
            return res.status(400).json({ error: 'Invalid date' });
        }

        const result = await db.collection('Slides').updateOne(
            { fileId: new mongoose.Types.ObjectId(id) },
            { $set: { expiresAt: parsedExpiry } }
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({ error: 'Slide not found' });
        }

        res.json({
            message: 'Expiry updated successfully',
            expiresAt: parsedExpiry ? parsedExpiry.toISOString() : null
        });
    } catch (err) {
        console.error('Failed to update expiry:', err);
        res.status(500).json({ error: 'Failed to update expiry' });
    }
});


app.post('/reorder-slides', isAuthenticated, async (req, res) => {
    try {
        const { order } = req.body;

        if (!Array.isArray(order) || order.length === 0) {
            return res.status(400).json({ error: 'Invalid order data' });
        }

        const slidesCollection = db.collection('Slides');

        for (const item of order) {
            const fileIdString = item.fileId?.trim();
            if (!fileIdString) {
                console.error(`Invalid or missing fileId:`, item.fileId);
                continue;
            }

            if (!mongoose.Types.ObjectId.isValid(fileIdString)) {
                console.error(`Invalid ObjectId format: ${fileIdString}`);
                continue;
            }

            const objectId = new mongoose.Types.ObjectId(fileIdString);

            await slidesCollection.updateOne(
                { fileId: objectId },
                { $set: { displayOrder: item.displayOrder } }
            );
        }

        res.json({ success: true, message: 'Reordering complete' });

    } catch (error) {
        console.error('Error in /reorder-slides:', error);
        res.status(500).json({ error: 'Internal server error', details: error.message });
   }
});

// I know this looks like it does nothing, but it is very important to keep the kiosk API not asleep. this should get called every 15 mins. 
app.get('/ping', (req, res) => {
    res.status(204).end();
});



// Custom 404 page
app.use((req, res) => {
    res.type('text/plain')
    res.status(404)
    res.send('404 - Not Found')
})

// Custom 500 page
app.use((err, req, res, next) => {
    console.error(err.message)
    res.type('text/plain')
    res.status(500)
    res.send('500 - Server Error')
})

// Start the server
app.listen(port, () => {
    console.log(`Server started on port ${port}`);
});
