
import express from 'express';
import mongoose from 'mongoose';

const router = express.Router();

const calendarEventSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  date: {
    type: String,
    required: true
  }
}, {
  timestamps: true
});

const CalendarEvent =
  mongoose.models.CalendarEvent ||
  mongoose.model('CalendarEvent', calendarEventSchema);

// GET all calendar events
router.get('/', async (req, res) => {
  try {
    const events = await CalendarEvent.find().sort({ date: 1 });
    res.json(events);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve calendar events' });
  }
});

// ADD calendar event
router.post('/', async (req, res) => {
  try {
    const { title, date } = req.body;

    if (!title || !date) {
      return res.status(400).json({
        error: 'Title and date are required'
      });
    }

    const event = await CalendarEvent.create({
      title,
      date
    });

    res.status(201).json(event);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create calendar event' });
  }
});

// EDIT calendar event
router.put('/:id', async (req, res) => {
  try {
    const event = await CalendarEvent.findByIdAndUpdate(
      req.params.id,
      {
        title: req.body.title,
        date: req.body.date
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    res.json(event);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update calendar event' });
  }
});

// DELETE calendar event
router.delete('/:id', async (req, res) => {
  try {
    const event = await CalendarEvent.findByIdAndDelete(req.params.id);

    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    res.json({ message: 'Event deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete calendar event' });
  }
});

export default router;
