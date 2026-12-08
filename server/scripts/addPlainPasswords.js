import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { User } from '../models/User.js';

dotenv.config();

const addPlainPasswordsToUsers = async () => {
  try {
    console.log('🔄 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elms_enterprise');
    console.log('✅ Connected to MongoDB');

    // Find all users without plainPassword
    const users = await User.find({ 
      $or: [
        { plainPassword: { $exists: false } },
        { plainPassword: null },
        { plainPassword: '' }
      ]
    });

    console.log(`\n📊 Found ${users.length} users without plain password`);

    if (users.length === 0) {
      console.log('✅ All users already have plain passwords!');
      process.exit(0);
    }

    // Update each user with a default plain password
    let updated = 0;
    for (const user of users) {
      // Set default password based on employeeId (you can change this logic)
      const defaultPassword = `${user.employeeId}@123`;
      
      // Update only plainPassword field (don't trigger pre-save hook)
      await User.updateOne(
        { _id: user._id },
        { $set: { plainPassword: defaultPassword } }
      );
      
      updated++;
      console.log(`✓ Updated user: ${user.employeeId} (${user.email}) - Password: ${defaultPassword}`);
    }

    console.log(`\n✅ Successfully updated ${updated} users!`);
    console.log('\n⚠️  IMPORTANT: These are DEFAULT passwords. Users should change them!');
    console.log('📋 Default Password Format: [EmployeeID]@123');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
};

addPlainPasswordsToUsers();
