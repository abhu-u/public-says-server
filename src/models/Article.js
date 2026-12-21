import mongoose from 'mongoose';

const articleSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Article title is required'],
      trim: true,
      maxlength: 200,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    excerpt: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500,
    },
    content: {
      type: String,
      default: '',
    },
    featuredImage: {
      type: String,
      default: '',
    },
    featuredImageFit: {
      type: String,
      enum: ['contain', 'fill', 'cover'],
      default: 'cover',
    },
    featuredImagePosition: {
      type: String,
      trim: true,
      default: '50% 50%',
    },
    heroImage: {
      type: String,
      default: '',
    },
    heroImageFit: {
      type: String,
      enum: ['contain', 'fill', 'cover'],
      default: 'cover',
    },
    heroImagePosition: {
      type: String,
      trim: true,
      default: '50% 50%',
    },
    galleryImages: {
      type: [String],
      default: [],
    },
    shareImage: {
      type: String,
      trim: true,
      default: '',
    },
    youtubeUrl: {
      type: String,
      trim: true,
      default: '',
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: [
        function () {
          return this.status !== 'Draft';
        },
        'Category is required',
      ],
      default: null,
      index: true,
    },
    tags: {
      type: [String],
      default: [],
      index: true,
    },
    status: {
      type: String,
      enum: ['Published', 'Draft', 'Scheduled'],
      default: 'Draft',
      index: true,
    },
    scheduledAt: {
      type: Date,
      default: null,
    },
    // Enforces 1 poll per article while allowing 1 poll to be linked to many articles
    pollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Poll',
      default: null,
      index: true,
    },
    views: {
      type: Number,
      default: 0,
      index: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Article', articleSchema);

