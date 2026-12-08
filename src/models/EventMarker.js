import mongoose from 'mongoose';

const eventMarkerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Marker name is required'],
      trim: true,
      maxlength: 100,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    color: {
      type: String,
      trim: true,
      default: '#FD4040',
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 300,
    },
  },
  { timestamps: true }
);

export default mongoose.model('EventMarker', eventMarkerSchema);

