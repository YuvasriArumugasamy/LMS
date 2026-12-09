import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { User } from '../models/User.js';

dotenv.config();

const removeFakePlainPasswords = async () => {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elms_enterprise');
    console.log('✅ Connected to MongoDB\n');

    // Remove all fake plain passwords (the ones ending with @123)
    const result = await User.updateMany(
      { plainPassword: { $regex: /@123$/ } },
      { $unset: { plainPassword: "" } }
    );

    console.log('✅ Removed fake plain passwords!');
    console.log(`📊 Updated ${result.modifiedCount} users\n`);
    
    console.log('⚠️  Note: Real passwords (hashed) are intact.');
    console.log('💡 Plain passwords will be saved when users change their passwords.\n');

    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
};

removeFakePlainPasswords();
