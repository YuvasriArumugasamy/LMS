import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const clearPlainPasswords = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elms_enterprise');
    const result = await mongoose.connection.collection('users').updateMany(
      { plainPassword: { $exists: true } },
      { $unset: { plainPassword: '' } }
    );
    console.log(`Removed plainPassword from ${result.modifiedCount} user records.`);
  } catch (error) {
    console.error('Failed to clear legacy plain passwords:', error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

clearPlainPasswords();
