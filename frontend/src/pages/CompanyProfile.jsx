import { Building2, Globe, Loader2, Lock, Mail, MapPin, Phone, ReceiptText } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Input, Label } from '../components/ui/Input';
import api from '../lib/api';

const EMPTY_FORM = {
  name: '',
  gst_number: '',
  phone: '',
  email: '',
  address_line1: '',
  address_line2: '',
  city: '',
  state: '',
  country: '',
  pincode: '',
  website: '',
  logo_url: ''
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function CompanyProfile() {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const isOwner = profile?.role === 'OWNER';

  const toForm = (data) => {
    const next = { ...EMPTY_FORM };
    Object.keys(EMPTY_FORM).forEach((key) => {
      next[key] = data[key] || '';
    });
    return next;
  };

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const response = await api.get('/company/profile');
        setProfile(response.data);
        setForm(toForm(response.data));
      } catch (error) {
        console.error('Failed to fetch company profile', error);
        toast.error(error.response?.data?.error || 'Failed to load company profile');
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, []);

  const setField = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const handleCancel = () => {
    setForm(toForm(profile));
    toast('Changes discarded');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (form.email && !EMAIL_REGEX.test(form.email.trim())) {
      toast.error('Please enter a valid email address');
      return;
    }
    setSaving(true);
    try {
      const response = await api.put('/company/profile', form);
      setProfile(response.data);
      setForm(toForm(response.data));
      toast.success('Company profile updated successfully');
    } catch (error) {
      console.error('Failed to update company profile', error);
      toast.error(error.response?.data?.error || 'Failed to update company profile');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex h-full items-center justify-center">Loading company profile...</div>;
  if (!profile) return <div className="flex h-full items-center justify-center text-muted-foreground">Company profile unavailable</div>;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Company Profile</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {isOwner
            ? 'View and manage your company information'
            : 'Company information (only the owner can make changes)'}
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Company Information */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 size={18} className="text-accent" /> Company Information
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="name" className="flex items-center gap-1.5 font-medium">
                  Company Name * {!isOwner && <Lock size={12} className="text-muted-foreground" />}
                </Label>
                <Input
                  id="name"
                  value={form.name}
                  onChange={setField('name')}
                  disabled={!isOwner}
                  className={!isOwner ? 'bg-muted/50' : ''}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5 text-muted-foreground">
                  <Lock size={12} /> Company Code
                </Label>
                <Input value={profile.invite_code} disabled className="bg-muted/50 font-mono" />
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5 text-muted-foreground">
                  <Lock size={12} /> Your Role
                </Label>
                <Input value={profile.role} disabled className="bg-muted/50" />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Business details */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ReceiptText size={18} className="text-accent" /> Business Details
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="gst_number">GST Number</Label>
                <Input
                  id="gst_number"
                  placeholder="22AAAAA0000A1Z5"
                  value={form.gst_number}
                  onChange={setField('gst_number')}
                  disabled={!isOwner}
                  className="font-mono"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone" className="flex items-center gap-1.5"><Phone size={12} /> Phone Number</Label>
                <Input
                  id="phone"
                  type="tel"
                  placeholder="+91 98765 43210"
                  value={form.phone}
                  onChange={setField('phone')}
                  disabled={!isOwner}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email" className="flex items-center gap-1.5"><Mail size={12} /> Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="accounts@company.com"
                  value={form.email}
                  onChange={setField('email')}
                  disabled={!isOwner}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="website" className="flex items-center gap-1.5"><Globe size={12} /> Website</Label>
                <Input
                  id="website"
                  placeholder="https://www.company.com"
                  value={form.website}
                  onChange={setField('website')}
                  disabled={!isOwner}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Address */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MapPin size={18} className="text-accent" /> Registered Address
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="address_line1">Address Line 1</Label>
                <Input
                  id="address_line1"
                  placeholder="Plot no, street, industrial area"
                  value={form.address_line1}
                  onChange={setField('address_line1')}
                  disabled={!isOwner}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="address_line2">Address Line 2</Label>
                <Input
                  id="address_line2"
                  placeholder="Landmark, locality (optional)"
                  value={form.address_line2}
                  onChange={setField('address_line2')}
                  disabled={!isOwner}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="city">City</Label>
                <Input id="city" value={form.city} onChange={setField('city')} disabled={!isOwner} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="state">State</Label>
                <Input id="state" value={form.state} onChange={setField('state')} disabled={!isOwner} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="country">Country</Label>
                <Input id="country" value={form.country} onChange={setField('country')} disabled={!isOwner} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pincode">Pincode / ZIP Code</Label>
                <Input id="pincode" value={form.pincode} onChange={setField('pincode')} disabled={!isOwner} />
              </div>
            </div>
          </CardContent>
        </Card>

        {isOwner && (
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={handleCancel} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 size={16} className="mr-1.5 animate-spin" />}
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
